"""Local-only FastAPI server for the office USB dual-PC & AI status monitor."""
import asyncio
import logging
import queue
import time
from typing import Optional
from urllib.parse import quote, urlparse

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import adb_guard, ai_tracker, audio_bridge, launcher, machine, remote, weather

DEFAULT_PORT = 8789
ALLOWED_HOSTS = {'127.0.0.1', 'localhost'}
WEB_DIR = machine.ROOT / 'web'

log = logging.getLogger('desktop_hub.server')
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
guard = adb_guard.AdbGuard(port=DEFAULT_PORT, root=machine.ROOT)
config = remote.load_config(machine.ROOT)
weather.service.set_city(config.get('weather', {}).get('city', weather.DEFAULT_CITY))

_sample_lock = asyncio.Lock()
_snapshot = {}
_sampled_at = 0.0
_remote_acked = {}  # app_id -> acked_until_ts


class AiEventBody(BaseModel):
    app: str = Field(default='antigravity', max_length=32)
    event: str = Field(default='', max_length=32)
    detail: str = Field(default='', max_length=160)
    step: Optional[int] = Field(default=None, ge=0, le=9999)
    progress: Optional[int] = Field(default=None, ge=0, le=100)
    error: str = Field(default='', max_length=200)


class AiAckBody(BaseModel):
    node: str = Field(default='local', max_length=16)
    app: str = Field(default='antigravity', max_length=32)


class WeatherConfigBody(BaseModel):
    city: str = Field(default='北京', max_length=48)


class NoCacheStaticFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
        return response


def _host_allowed(host_header):
    if not host_header:
        return False
    hostname = host_header.split(':', 1)[0].lower()
    return hostname in ALLOWED_HOSTS


def check_origin(conn, require_origin=False):
    """Restrict access strictly to local loopback host and matching Origin."""
    host = conn.headers.get('host', '')
    if not _host_allowed(host):
        return False
    origin = conn.headers.get('origin')
    if not origin:
        return not require_origin
    parsed = urlparse(origin)
    return parsed.scheme == 'http' and parsed.netloc.lower() == host.lower()


def _apply_remote_acks(remote_data):
    ai_map = remote_data.get('ai')
    if not isinstance(ai_map, dict):
        return
    for app_id, state in ai_map.items():
        if not isinstance(state, dict):
            continue
        acked_until = _remote_acked.get(app_id, 0)
        if state.get('status') in ('done', 'error') and state.get('finishedAt', 0) <= acked_until:
            state['status'] = 'idle'
            state['detail'] = '空闲待命'
            state['progress'] = 0


def _build_ai_cards(local_data, remote_data):
    """Assemble the 3 ordered AI status cards for the right squad panel."""
    local_ip = local_data.get('ip', '127.0.0.1')
    local_short = local_data.get('shortIp') or machine.short_ip(local_ip)
    remote_ip = remote_data.get('ip') or config['remote'].get('host', '192.168.1.85')
    remote_short = remote_data.get('shortIp') or machine.short_ip(remote_ip)
    remote_online = bool(remote_data.get('online'))

    local_ag = dict((local_data.get('ai') or {}).get('antigravity') or {})
    local_ag.setdefault('status', 'idle')
    local_ag.setdefault('detail', '空闲待命')
    local_ag['key'] = 'local:antigravity'
    local_ag['node'] = 'local'
    local_ag['app'] = 'antigravity'
    local_ag['nodeLabel'] = local_short
    local_ag['ip'] = local_ip
    local_ag['name'] = 'Antigravity'
    local_ag['activity'] = local_ag.get('activity') or ai_tracker.classify_activity(
        local_ag.get('status'), local_ag.get('detail'), local_ag.get('duration'), local_ag.get('step')
    )

    cards = [local_ag]
    for app_id, title in (('antigravity', 'Antigravity'), ('codex', 'ChatGPT')):
        if remote_online:
            item = dict((remote_data.get('ai') or {}).get(app_id) or {})
            item.setdefault('status', 'idle')
            item.setdefault('detail', '空闲待命')
        else:
            item = {
                'status': 'offline',
                'detail': f'{remote_ip} 未连接',
                'step': 0,
                'progress': 0,
                'startedAt': 0,
                'finishedAt': 0,
                'duration': 0,
            }
        item['key'] = f'remote:{app_id}'
        item['node'] = 'remote'
        item['app'] = app_id
        item['nodeLabel'] = remote_short
        item['ip'] = remote_ip
        item['name'] = title
        item['activity'] = item.get('activity') or ai_tracker.classify_activity(
            item.get('status'), item.get('detail'), item.get('duration'), item.get('step')
        )
        cards.append(item)
    return cards


async def get_snapshot():
    global _snapshot, _sampled_at
    async with _sample_lock:
        now = time.monotonic()
        if not _snapshot or now - _sampled_at >= 0.9:
            local_task = asyncio.to_thread(machine.sample)
            remote_task = asyncio.to_thread(remote.fetch_remote, config['remote'])
            local_data, remote_data = await asyncio.gather(local_task, remote_task)
            local_data['label'] = config.get('localName') or local_data.get('ip') or '127.0.0.1'
            _apply_remote_acks(remote_data)
            merged = dict(local_data)
            merged['local'] = local_data
            merged['remote'] = remote_data
            merged['aiCards'] = _build_ai_cards(local_data, remote_data)
            _snapshot = merged
            _sampled_at = now
        return dict(_snapshot), _sampled_at


@app.get('/api/health')
async def health(request: Request):
    if not check_origin(request, require_origin=False):
        raise HTTPException(403, 'Forbidden host')
    data, stamp = await get_snapshot()
    return {
        'ok': True,
        'port': guard.port,
        'host': data.get('host', ''),
        'remoteOnline': bool(data.get('remote', {}).get('online')),
        'bootTime': data.get('bootTime', ''),
        'tokens': {
            'local': data.get('local', {}).get('tokens'),
            'remote': data.get('remote', {}).get('tokens'),
        },
        'audio': audio_bridge.bridge.status(),
        'aiCards': data.get('aiCards', []),
        'stamp': stamp,
        'adb': guard.snapshot(),
    }


@app.post('/api/ai/event')
async def ai_event(request: Request, body: AiEventBody):
    global _sampled_at
    if not check_origin(request, require_origin=True):
        raise HTTPException(403, 'Invalid origin')
    state = machine.local_ai.record_event(
        app_id=body.app,
        event=body.event,
        detail=body.detail,
        step=body.step,
        progress=body.progress,
        error=body.error,
    )
    _sampled_at = 0.0
    return {'ok': True, 'state': state}


@app.post('/api/ai/ack')
async def ai_ack(request: Request, body: AiAckBody):
    global _sampled_at
    if not check_origin(request, require_origin=True):
        raise HTTPException(403, 'Invalid origin')
    if body.node == 'local':
        machine.local_ai.acknowledge(body.app)
    else:
        _remote_acked[body.app.lower()] = int(time.time()) + 2
    _sampled_at = 0.0
    return {'ok': True}


@app.post('/api/ai/focus')
async def ai_focus(request: Request, body: AiAckBody):
    global _sampled_at
    if not check_origin(request, require_origin=True):
        raise HTTPException(403, 'Invalid origin')
    if body.app.lower() not in launcher.ALLOWED_APPS:
        raise HTTPException(400, '不支持的应用')

    # Also clear any Done/Error highlight when user taps the card to jump to the app
    if body.node == 'local':
        machine.local_ai.acknowledge(body.app)
        result = await asyncio.to_thread(launcher.focus_or_launch, body.app)
        prefix = config.get('localName') or machine.local_lan_ip()
    else:
        _remote_acked[body.app.lower()] = int(time.time()) + 2
        result = await asyncio.to_thread(remote.focus_remote, config['remote'], body.app)
        prefix = config.get('remote', {}).get('name') or config.get('remote', {}).get('host', '192.168.1.85')

    _sampled_at = 0.0
    if not result.get('ok'):
        raise HTTPException(409, result.get('message', '切换失败'))
    msg = result.get('message', '已打开')
    return {'ok': True, 'message': f'{prefix} · {msg}'}


@app.post('/api/desktop')
async def toggle_desktop(request: Request, body: AiAckBody):
    if not check_origin(request, require_origin=True):
        raise HTTPException(403, 'Invalid origin')
    if body.node == 'local':
        result = await asyncio.to_thread(launcher.show_desktop)
        prefix = config.get('localName') or machine.local_lan_ip()
    else:
        result = await asyncio.to_thread(remote.desktop_remote, config['remote'])
        prefix = config.get('remote', {}).get('name') or config.get('remote', {}).get('host', '192.168.1.85')
    if not result.get('ok'):
        raise HTTPException(409, result.get('message', '操作失败'))
    return {'ok': True, 'message': f'{prefix} · {result.get("message", "已切换显示桌面")}'}


@app.post('/api/adb/open')
async def adb_open(request: Request):
    if not check_origin(request, require_origin=True):
        raise HTTPException(403, 'Invalid origin')
    state = await asyncio.to_thread(guard.reconnect, True)
    return {'ok': state.get('status') == 'connected', 'adb': state}


@app.get('/api/weather')
async def get_weather(request: Request, force: bool = False):
    if not check_origin(request, require_origin=False):
        raise HTTPException(403, 'Forbidden host')
    return await asyncio.to_thread(weather.service.get_weather, force)


@app.post('/api/weather/config')
async def set_weather_config(request: Request, body: WeatherConfigBody):
    if not check_origin(request, require_origin=True):
        raise HTTPException(403, 'Invalid origin')
    city = remote.save_weather_city(machine.ROOT, body.city)
    config.setdefault('weather', {})['city'] = city
    weather.service.set_city(city)
    data = await asyncio.to_thread(weather.service.get_weather, True)
    return {'ok': True, 'city': city, 'weather': data}


@app.get('/api/audio/status')
async def audio_status(request: Request):
    if not check_origin(request, require_origin=False):
        raise HTTPException(403, 'Forbidden host')
    st = audio_bridge.bridge.status()
    if not st.get('device') and st.get('supported'):
        probe = await asyncio.to_thread(audio_bridge.bridge.probe_device)
        st.update({k: v for k, v in probe.items() if k in ('device', 'rate', 'channels', 'error') and v})
    return {'ok': True, **st}


@app.get('/api/audio/stream')
async def audio_stream(request: Request):
    if not check_origin(request, require_origin=False):
        raise HTTPException(403, 'Forbidden host')
    try:
        q, meta = await asyncio.to_thread(audio_bridge.bridge.subscribe)
    except Exception as exc:
        raise HTTPException(503, f'无法捕获电脑音频: {exc}')

    async def gen():
        rate = meta['rate']
        channels = meta['channels']
        frame_bytes = channels * 2
        chunk_sec = 0.020
        chunk_bytes = int(rate * chunk_sec) * frame_bytes
        silence = bytes(chunk_bytes)
        keepalive = bytes(frame_bytes)  # 4-byte aligned single silent frame
        idle_grace = 0.10       # Never inject silence during active WASAPI jitter
        deep_idle_after = 2.80  # After AudioTrack enters 2.5s standby, drop to 1 Hz keepalive
        last_real_at = time.monotonic()
        next_sil_at = last_real_at
        buf = bytearray()
        try:
            while True:
                if await request.is_disconnected():
                    break
                now_t = time.monotonic()
                silent_for = now_t - last_real_at
                if silent_for >= deep_idle_after:
                    timeout = 1.0
                elif silent_for >= idle_grace:
                    timeout = chunk_sec
                else:
                    timeout = 0.05
                try:
                    chunk = await asyncio.to_thread(q.get, True, timeout)
                    if chunk:
                        last_real_at = time.monotonic()
                        next_sil_at = last_real_at
                        buf.extend(chunk)
                        # Drain any additional queued frames immediately to minimize jitter
                        while True:
                            try:
                                extra = q.get_nowait()
                                if extra:
                                    buf.extend(extra)
                            except queue.Empty:
                                break
                        # Emit exact frame-aligned chunks (always multiples of frame_bytes)
                        send_len = (len(buf) // frame_bytes) * frame_bytes
                        if send_len > 0:
                            out = bytes(buf[:send_len])
                            del buf[:send_len]
                            yield out
                except queue.Empty:
                    now_t = time.monotonic()
                    silent_for = now_t - last_real_at
                    if silent_for >= idle_grace:
                        if buf:
                            send_len = (len(buf) // frame_bytes) * frame_bytes
                            if send_len > 0:
                                out = bytes(buf[:send_len])
                                del buf[:send_len]
                                yield out
                            buf.clear()
                        if silent_for >= deep_idle_after:
                            if now_t >= next_sil_at:
                                next_sil_at = now_t + 1.0
                                yield keepalive
                        elif now_t >= next_sil_at:
                            next_sil_at = now_t + chunk_sec
                            yield silence
        finally:
            audio_bridge.bridge.unsubscribe(q)

    headers = {
        'Cache-Control': 'no-store',
        'X-Audio-Rate': str(meta['rate']),
        'X-Audio-Channels': str(meta['channels']),
        'X-Audio-Bits': str(meta['bits']),
        'X-Audio-Device': quote(str(meta.get('device', '')), safe=''),
    }
    return StreamingResponse(gen(), media_type='application/octet-stream', headers=headers)


@app.websocket('/ws')
async def stream(ws: WebSocket):
    if not check_origin(ws, require_origin=True):
        await ws.close(code=1008)
        return
    await ws.accept()
    try:
        while True:
            data, stamp = await get_snapshot()
            payload = dict(data, adb=guard.snapshot(), stamp=stamp, port=guard.port)
            await ws.send_json(payload)
            await asyncio.sleep(1.0)
    except (OSError, RuntimeError, WebSocketDisconnect):
        pass


@app.get('/desktop-hub-office.apk')
async def office_apk(request: Request):
    if not check_origin(request, require_origin=False):
        raise HTTPException(403, 'Forbidden host')
    path = WEB_DIR / 'desktop-hub-office.apk'
    if not path.is_file():
        raise HTTPException(404, 'APK not built')
    return FileResponse(
        path,
        media_type='application/vnd.android.package-archive',
        filename='desktop-hub-office.apk',
        headers={'Cache-Control': 'no-store'},
    )


app.mount('/', NoCacheStaticFiles(directory=WEB_DIR, html=True), name='web')


def configure_guard(port=DEFAULT_PORT, auto_open=True):
    global guard, config
    config = remote.load_config(machine.ROOT)
    weather.service.set_city(config.get('weather', {}).get('city', weather.DEFAULT_CITY))
    guard = adb_guard.AdbGuard(port=port, root=machine.ROOT, auto_open=auto_open)
    return guard


if __name__ == '__main__':
    import argparse
    import uvicorn

    parser = argparse.ArgumentParser(description='Desktop Hub Office USB Dual-PC & AI Monitor')
    parser.add_argument('--port', type=int, default=DEFAULT_PORT)
    parser.add_argument('--no-auto-open', action='store_true', help='Do not auto-open phone app/browser on USB connect')
    parser.add_argument('--no-adb', action='store_true', help='Disable background ADB reverse guard')
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
    configure_guard(port=args.port, auto_open=not args.no_auto_open)
    print(f'Desktop Hub Office | http://127.0.0.1:{args.port}/ | Remote: {remote.remote_url(config["remote"])}', flush=True)
    if not args.no_adb:
        guard.start()
    try:
        uvicorn.run(
            app,
            host='127.0.0.1',
            port=args.port,
            proxy_headers=False,
            ws='websockets-sansio',
        )
    finally:
        audio_bridge.bridge.shutdown()
        guard.stop()
