"""Standalone Windows tray metrics & AI state agent for the secondary PC (192.168.1.85).

Monitors:
  - System CPU, RAM, Network, Disk IO, Today's earliest boot time, Display Hz
  - Antigravity & Codex (GPT) execution state (Running / Done / Idle / Offline)
  - CC-Switch today/week token usage (10-minute cached read-only SQLite query)

Runs silently in the Windows system tray (no CMD window) with a built-in
"开机自启动" toggle in the right-click menu.
"""
import argparse
import ctypes
import json
import logging
import os
import socket
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from logging.handlers import RotatingFileHandler
from pathlib import Path

import psutil

from server import ai_tracker, autostart, launcher, token_usage

AUTOSTART_NAME = 'DesktopHubAgent'
HOSTNAME = socket.gethostname()
CPU_LOGICAL = psutil.cpu_count(logical=True) or 0
CPU_PHYSICAL = psutil.cpu_count(logical=False) or 0
log = logging.getLogger('desktop_hub.agent')

psutil.cpu_percent(interval=None)

tracker = ai_tracker.AiTracker(apps=('antigravity', 'codex'))

_lock = threading.Lock()
_last_net = None
_last_disk = None
_cache = None
_cache_at = 0.0
_sampler_stop = threading.Event()
_nv = None
_gpu_handle = None

try:
    import pynvml as _nvml

    _nvml.nvmlInit()
    _gpu_handle = _nvml.nvmlDeviceGetHandleByIndex(0)
    _nv = _nvml
except Exception:
    _nv = None
    _gpu_handle = None


class _DEVMODEW(ctypes.Structure):
    _fields_ = [
        ('dmDeviceName', ctypes.c_wchar * 32),
        ('dmSpecVersion', ctypes.c_ushort),
        ('dmDriverVersion', ctypes.c_ushort),
        ('dmSize', ctypes.c_ushort),
        ('dmDriverExtra', ctypes.c_ushort),
        ('dmFields', ctypes.c_ulong),
        ('dmPositionX', ctypes.c_long),
        ('dmPositionY', ctypes.c_long),
        ('dmDisplayOrientation', ctypes.c_ulong),
        ('dmDisplayFixedOutput', ctypes.c_ulong),
        ('dmColor', ctypes.c_short),
        ('dmDuplex', ctypes.c_short),
        ('dmYResolution', ctypes.c_short),
        ('dmTTOption', ctypes.c_short),
        ('dmCollate', ctypes.c_short),
        ('dmFormName', ctypes.c_wchar * 32),
        ('dmLogPixels', ctypes.c_ushort),
        ('dmBitsPerPel', ctypes.c_ulong),
        ('dmPelsWidth', ctypes.c_ulong),
        ('dmPelsHeight', ctypes.c_ulong),
        ('dmDisplayFlags', ctypes.c_ulong),
        ('dmDisplayFrequency', ctypes.c_ulong),
        ('dmICMMethod', ctypes.c_ulong),
        ('dmICMIntent', ctypes.c_ulong),
        ('dmMediaType', ctypes.c_ulong),
        ('dmDitherType', ctypes.c_ulong),
        ('dmReserved1', ctypes.c_ulong),
        ('dmReserved2', ctypes.c_ulong),
        ('dmPanningWidth', ctypes.c_ulong),
        ('dmPanningHeight', ctypes.c_ulong),
    ]


def _read_display():
    try:
        dm = _DEVMODEW()
        dm.dmSize = ctypes.sizeof(_DEVMODEW)
        if ctypes.windll.user32.EnumDisplaySettingsW(None, -1, ctypes.byref(dm)):
            hz = int(dm.dmDisplayFrequency)
            w = int(dm.dmPelsWidth)
            h = int(dm.dmPelsHeight)
            if w > 0 and h > 0 and hz > 0:
                return {'width': w, 'height': h, 'hz': hz}
    except Exception:
        pass
    return None


def _read_gpu():
    if _nv is None or _gpu_handle is None:
        return None
    try:
        util = _nv.nvmlDeviceGetUtilizationRates(_gpu_handle).gpu
        mem = _nv.nvmlDeviceGetMemoryInfo(_gpu_handle)
        temp = _nv.nvmlDeviceGetTemperature(_gpu_handle, _nv.NVML_TEMPERATURE_GPU)
        pct = round(mem.used * 100 / mem.total) if mem.total else 0
        return {
            'util': int(util),
            'temp': int(temp),
            'vram': {'used': int(mem.used), 'total': int(mem.total), 'percent': pct},
        }
    except Exception:
        return None


def sample():
    global _last_net, _last_disk, _cache, _cache_at
    with _lock:
        now = time.monotonic()
        if _cache is not None and now - _cache_at < 0.85:
            return _cache

        cpu = round(psutil.cpu_percent(interval=None))
        cpu_freq = None
        try:
            freq = psutil.cpu_freq()
            if freq and freq.current:
                cpu_freq = round(freq.current)
        except Exception:
            pass

        ram = psutil.virtual_memory()
        ram_used = max(0, ram.total - ram.available)
        ram_pct = round(ram_used * 100 / ram.total) if ram.total else 0

        net_down = 0.0
        net_up = 0.0
        try:
            net = psutil.net_io_counters()
            if net is not None:
                if _last_net is not None:
                    dt = max(0.05, now - _last_net[0])
                    net_down = max(0.0, (net.bytes_recv - _last_net[1]) / dt)
                    net_up = max(0.0, (net.bytes_sent - _last_net[2]) / dt)
                _last_net = (now, net.bytes_recv, net.bytes_sent)
        except Exception:
            pass

        disk_read = 0.0
        disk_write = 0.0
        try:
            dio = psutil.disk_io_counters()
            if dio is not None:
                if _last_disk is not None:
                    dt = max(0.05, now - _last_disk[0])
                    disk_read = max(0.0, (dio.read_bytes - _last_disk[1]) / dt)
                    disk_write = max(0.0, (dio.write_bytes - _last_disk[2]) / dt)
                _last_disk = (now, dio.read_bytes, dio.write_bytes)
        except Exception:
            pass

        boot = ai_tracker.today_earliest_boot()
        data = {
            'online': True,
            'host': HOSTNAME,
            'cpu': int(cpu),
            'cpuCores': CPU_LOGICAL,
            'cpuPhysical': CPU_PHYSICAL,
            'cpuFreq': cpu_freq,
            'ram': {'used': int(ram_used), 'total': int(ram.total), 'percent': int(ram_pct)},
            'diskRead': round(disk_read),
            'diskWrite': round(disk_write),
            'netDown': round(net_down),
            'netUp': round(net_up),
            'uptime': int(max(0, time.time() - psutil.boot_time())),
            'bootTime': boot['label'],
            'bootTs': boot['ts'],
            'ai': tracker.snapshot(),
            'tokens': token_usage.snapshot(),
        }
        disp = _read_display()
        if disp:
            data['display'] = disp
        gpu = _read_gpu()
        if gpu:
            data['gpu'] = gpu

        _cache = data
        _cache_at = now
        return data


def get_cached_sample():
    """Return latest background-sampled snapshot immediately (0ms HTTP latency)."""
    with _lock:
        if _cache is not None:
            return _cache
    return sample()


def _sampler_loop():
    while not _sampler_stop.is_set():
        try:
            sample()
        except Exception:
            pass
        _sampler_stop.wait(1.0)


def make_handler(token='', allowed_ip=''):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            return

        def _reply(self, code, obj):
            body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
            self.send_response(code)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self):
            if allowed_ip and self.client_address[0] not in (allowed_ip, '127.0.0.1'):
                self._reply(403, {'error': 'forbidden'})
                return False
            if token and self.headers.get('X-Hub-Token', '') != token:
                self._reply(403, {'error': 'invalid token'})
                return False
            return True

        def do_GET(self):
            if not self._authorized():
                return
            if self.path == '/metrics':
                self._reply(200, get_cached_sample())
            elif self.path == '/debug/ai':
                self._reply(200, tracker.diagnostics())
            elif self.path == '/health':
                self._reply(200, {'ok': True, 'host': HOSTNAME})
            else:
                self._reply(404, {'error': 'not found'})

        def do_POST(self):
            if self.path == '/desktop':
                if not self._authorized():
                    return
                result = launcher.show_desktop()
                self._reply(200, result)
                return

            if self.path == '/focus':
                if not self._authorized():
                    return
                try:
                    length = int(self.headers.get('Content-Length', '0'))
                    raw = self.rfile.read(min(length, 4096)).decode('utf-8', errors='replace')
                    body = json.loads(raw) if raw.strip() else {}
                except Exception:
                    body = {}
                result = launcher.focus_or_launch(body.get('app', ''))
                self._reply(200 if result.get('ok') else 404, result)
                return

            # Local hook reports from this PC only (127.0.0.1)
            if self.client_address[0] != '127.0.0.1':
                self._reply(403, {'error': 'local only'})
                return
            if self.path not in ('/api/ai/event', '/ai/event'):
                self._reply(404, {'error': 'not found'})
                return
            try:
                length = int(self.headers.get('Content-Length', '0'))
                raw = self.rfile.read(min(length, 16384)).decode('utf-8', errors='replace')
                body = json.loads(raw) if raw.strip() else {}
            except Exception:
                body = {}
            state = tracker.record_event(
                app_id=body.get('app', 'antigravity'),
                event=body.get('event', ''),
                detail=body.get('detail', ''),
                step=body.get('step'),
                progress=body.get('progress'),
                error=body.get('error', ''),
            )
            self._reply(200, {'ok': True, 'state': state})

    return Handler


def _app_dir() -> Path:
    if getattr(sys, 'frozen', False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def _log_path() -> Path:
    candidate = _app_dir() / 'hub-agent.log'
    try:
        candidate.parent.mkdir(parents=True, exist_ok=True)
        with candidate.open('a', encoding='utf-8'):
            pass
        return candidate
    except OSError:
        return Path(tempfile.gettempdir()) / 'desktop-hub-agent.log'


def _setup_logging(console: bool = False) -> Path:
    path = _log_path()
    handlers: list[logging.Handler] = [
        RotatingFileHandler(path, maxBytes=256000, backupCount=1, encoding='utf-8')
    ]
    if console and sys.stderr is not None:
        handlers.append(logging.StreamHandler(sys.stderr))
    logging.basicConfig(
        level=logging.INFO,
        format='%(asctime)s %(levelname)s %(message)s',
        handlers=handlers,
        force=True,
    )
    return path


_dialog_lock = threading.Lock()


def _msgbox(text: str, title: str = 'Desktop Hub Agent', flags: int = 0x10040) -> None:
    try:
        ctypes.windll.user32.MessageBoxW(0, str(text), str(title), int(flags))
    except Exception:
        pass


def _msgbox_async(text: str, title: str = 'Desktop Hub Agent', flags: int = 0x10040) -> None:
    """Show a native dialog off pystray's message-pump thread without stacking duplicates."""
    def worker():
        if not _dialog_lock.acquire(blocking=False):
            return
        try:
            _msgbox(text, title, flags)
        finally:
            _dialog_lock.release()

    threading.Thread(target=worker, name='agent-dialog', daemon=True).start()


def _build_autostart_cmd(args) -> str:
    extra = []
    if args.host and args.host != '0.0.0.0':
        extra.extend(['--host', args.host])
    if args.port and int(args.port) != 8790:
        extra.extend(['--port', str(int(args.port))])
    if args.token:
        extra.extend(['--token', args.token])
    if args.allow:
        extra.extend(['--allow', args.allow])

    if getattr(sys, 'frozen', False):
        parts = [f'"{Path(sys.executable).resolve()}"']
    else:
        py = Path(sys.executable).resolve()
        pyw = py.with_name('pythonw.exe')
        exe = pyw if pyw.is_file() else py
        parts = [f'"{exe}"', f'"{Path(__file__).resolve()}"']

    for tok in extra:
        parts.append(f'"{tok}"' if ' ' in tok else tok)
    return ' '.join(parts)


def _load_tray_icon():
    from PIL import Image, ImageDraw

    candidates = []
    meipass = getattr(sys, '_MEIPASS', '')
    if meipass:
        candidates.append(Path(meipass) / 'server' / 'hub.ico')
    candidates.append(_app_dir() / 'server' / 'hub.ico')
    for p in candidates:
        if p.is_file():
            try:
                return Image.open(p)
            except Exception:
                pass
    im = Image.new('RGB', (64, 64), '#0d1014')
    draw = ImageDraw.Draw(im)
    for x in (8, 22, 36):
        draw.polygon([(x, 48), (x + 14, 16), (x + 22, 16), (x + 8, 48)], fill='#3ef08e')
    return im


def _format_tokens_m(val: int) -> str:
    if val <= 0:
        return '0M'
    m = val / 1_000_000.0
    if m >= 1000:
        return f'{m:.0f}M'
    if m >= 0.1:
        return f'{m:.1f}M'
    return f'{m:.2f}M'


def _run_tray(server: ThreadingHTTPServer, args, log_file: Path) -> None:
    import pystray

    cmd = _build_autostart_cmd(args)
    autostart.sync_path_if_enabled(AUTOSTART_NAME, cmd)

    def _show_status(*_cb_args):
        def worker():
            if not _dialog_lock.acquire(blocking=False):
                return
            try:
                snap = get_cached_sample()
                ai = snap.get('ai') or {}
                ag = (ai.get('antigravity') or {}).get('status', 'idle')
                cx = (ai.get('codex') or {}).get('status', 'idle')
                tok = snap.get('tokens') or {}
                tok_txt = _format_tokens_m(int(tok.get('today', 0))) if tok.get('available') else '未检测到 CC-Switch'
                auto_txt = '已开启' if autostart.is_enabled(AUTOSTART_NAME) else '未开启'
                lines = [
                    f'本机名称：{HOSTNAME}',
                    f'监听地址：http://{args.host}:{args.port}/metrics',
                    f'开机自启动：{auto_txt}',
                    f'今日消耗 Token：{tok_txt}',
                    f'AI 状态：Antigravity ({ag}) · Codex ({cx})',
                    '',
                    '右键托盘图标可一键切换“开机自启动”或退出。',
                ]
                _msgbox('\n'.join(lines), 'Desktop Hub Agent · 副机监控')
            finally:
                _dialog_lock.release()

        threading.Thread(target=worker, name='agent-status-dialog', daemon=True).start()

    def _toggle_autostart(icon, _item):
        want = not autostart.is_enabled(AUTOSTART_NAME)
        try:
            autostart.set_enabled(AUTOSTART_NAME, cmd, want)
            log.info('Autostart set to %s (%s)', want, cmd)
            icon.update_menu()
        except Exception as exc:
            log.exception('Failed to toggle autostart')
            _msgbox_async(f'设置开机自启动失败：{exc}', 'Desktop Hub Agent', 0x10030)

    def _refresh_tokens(*_cb_args):
        def worker():
            res = token_usage.snapshot(force=True)
            sample()
            if res.get('available'):
                _msgbox_async(
                    f'今日消耗 Token：{_format_tokens_m(int(res.get("today", 0)))}',
                    'Desktop Hub Agent · Token 已刷新',
                )
            else:
                _msgbox_async('未找到本机 CC-Switch 数据库 (~/.cc-switch/cc-switch.db)。', 'Desktop Hub Agent', 0x10030)

        threading.Thread(target=worker, daemon=True).start()

    def _open_log():
        try:
            os.startfile(str(log_file))
        except Exception:
            pass

    def _quit(icon, _item):
        log.info('Tray exit requested')
        _sampler_stop.set()
        threading.Thread(target=server.shutdown, daemon=True).start()
        icon.stop()

    item = pystray.MenuItem
    icon = pystray.Icon(
        'Desktop Hub Agent',
        _load_tray_icon(),
        f'Desktop Hub Agent ({HOSTNAME} · :{args.port})',
        pystray.Menu(
            item('查看运行状态', _show_status, default=True),
            item(
                '开机自启动',
                _toggle_autostart,
                checked=lambda _item: autostart.is_enabled(AUTOSTART_NAME),
            ),
            item('立即刷新 Token 统计', _refresh_tokens),
            item('打开运行日志', _open_log),
            pystray.Menu.SEPARATOR,
            item('退出', _quit),
        ),
    )

    http_thread = threading.Thread(target=server.serve_forever, name='agent-http', daemon=True)
    http_thread.start()
    log.info('Desktop Hub Agent (%s) running in tray on http://%s:%d/metrics', HOSTNAME, args.host, args.port)
    try:
        icon.run()
    finally:
        _sampler_stop.set()
        server.shutdown()
        server.server_close()


def main():
    parser = argparse.ArgumentParser(description='Desktop Hub Remote Metrics & AI Agent')
    parser.add_argument('--host', default='0.0.0.0')
    parser.add_argument('--port', type=int, default=8790)
    parser.add_argument('--token', default=os.environ.get('HUB_AGENT_TOKEN', ''))
    parser.add_argument('--allow', default=os.environ.get('HUB_AGENT_ALLOW', ''), help='Restrict to main PC IP')
    parser.add_argument('--no-tray', action='store_true', help='Run in console mode without system tray')
    args = parser.parse_args()

    use_tray = not args.no_tray
    log_file = _setup_logging(console=not use_tray)

    try:
        server = ThreadingHTTPServer((args.host, args.port), make_handler(args.token, args.allow))
    except OSError as exc:
        log.warning('Failed to bind %s:%d: %s', args.host, args.port, exc)
        if use_tray:
            _msgbox(
                f'端口 {args.port} 已被占用。\n如果 Desktop Hub Agent 已在后台运行，请查看右下角系统托盘图标。',
                'Desktop Hub Agent',
                0x10040,
            )
        else:
            print(f'Failed to bind {args.host}:{args.port}: {exc}', flush=True)
        return

    sample()
    _sampler_stop.clear()
    sampler_thread = threading.Thread(target=_sampler_loop, name='agent-sampler', daemon=True)
    sampler_thread.start()

    if use_tray:
        try:
            _run_tray(server, args, log_file)
            return
        except Exception:
            log.exception('Tray startup failed, falling back to background server')

    log.info('Desktop Hub Agent (%s) listening on http://%s:%d/metrics', HOSTNAME, args.host, args.port)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        _sampler_stop.set()
        server.server_close()


if __name__ == '__main__':
    main()
