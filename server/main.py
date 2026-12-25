"""Local-only FastAPI server for the office USB resource monitor."""
import asyncio
import logging
import time
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

from . import adb_guard, machine

DEFAULT_PORT = 8789
ALLOWED_HOSTS = {'127.0.0.1', 'localhost'}
WEB_DIR = machine.ROOT / 'web'

log = logging.getLogger('desktop_hub.server')
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
guard = adb_guard.AdbGuard(port=DEFAULT_PORT, root=machine.ROOT)

_sample_lock = asyncio.Lock()
_snapshot = {}
_sampled_at = 0.0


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


async def get_snapshot():
    global _snapshot, _sampled_at
    async with _sample_lock:
        now = time.monotonic()
        if not _snapshot or now - _sampled_at >= 0.9:
            _snapshot = await asyncio.to_thread(machine.sample)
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
        'stamp': stamp,
        'adb': guard.snapshot(),
    }


@app.post('/api/adb/open')
async def adb_open(request: Request):
    if not check_origin(request, require_origin=True):
        raise HTTPException(403, 'Invalid origin')
    state = await asyncio.to_thread(guard.reconnect, True)
    return {'ok': state.get('status') == 'connected', 'adb': state}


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


app.mount('/', NoCacheStaticFiles(directory=WEB_DIR, html=True), name='web')


def configure_guard(port=DEFAULT_PORT, auto_open=True):
    global guard
    guard = adb_guard.AdbGuard(port=port, root=machine.ROOT, auto_open=auto_open)
    return guard


if __name__ == '__main__':
    import argparse
    import uvicorn

    parser = argparse.ArgumentParser(description='Desktop Hub Office USB Monitor')
    parser.add_argument('--port', type=int, default=DEFAULT_PORT)
    parser.add_argument('--no-auto-open', action='store_true', help='Do not auto-open browser on USB connect')
    parser.add_argument('--no-adb', action='store_true', help='Disable background ADB reverse guard')
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
    configure_guard(port=args.port, auto_open=not args.no_auto_open)
    print(f'Desktop Hub Office | http://127.0.0.1:{args.port}/', flush=True)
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
        guard.stop()
