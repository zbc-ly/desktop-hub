"""Standalone read-only metrics & AI state agent for the secondary PC (192.168.1.85).

Monitors:
  - System CPU, RAM, Network, Disk IO, Today's earliest boot time, Display Hz
  - Antigravity & Codex (GPT) execution state (Running / Done / Idle / Offline)

Run on secondary PC:
    hub-agent.exe   (or: python agent.py --port 8790)
"""
import argparse
import ctypes
import json
import os
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import psutil

from server import ai_tracker, launcher, token_usage

HOSTNAME = socket.gethostname()
CPU_LOGICAL = psutil.cpu_count(logical=True) or 0
CPU_PHYSICAL = psutil.cpu_count(logical=False) or 0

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


def main():
    parser = argparse.ArgumentParser(description='Desktop Hub Remote Metrics & AI Agent')
    parser.add_argument('--host', default='0.0.0.0')
    parser.add_argument('--port', type=int, default=8790)
    parser.add_argument('--token', default=os.environ.get('HUB_AGENT_TOKEN', ''))
    parser.add_argument('--allow', default=os.environ.get('HUB_AGENT_ALLOW', ''), help='Restrict to main PC IP')
    args = parser.parse_args()

    try:
        server = ThreadingHTTPServer((args.host, args.port), make_handler(args.token, args.allow))
    except OSError as exc:
        print(f'Failed to bind {args.host}:{args.port}: {exc}', flush=True)
        input('Press Enter to exit...')
        return
    sample()
    _sampler_stop.clear()
    sampler_thread = threading.Thread(target=_sampler_loop, name='agent-sampler', daemon=True)
    sampler_thread.start()
    print(f'Desktop Hub Agent ({HOSTNAME}) listening on http://{args.host}:{args.port}/metrics', flush=True)
    print('Tracking AI apps: Antigravity + Codex (GPT). Keep this window open.', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        _sampler_stop.set()
        server.server_close()


if __name__ == '__main__':
    main()
