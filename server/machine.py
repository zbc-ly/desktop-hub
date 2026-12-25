"""Lightweight Windows system resource monitor for the office USB console."""
import ctypes
import ipaddress
import os
import socket
import time
from pathlib import Path

import psutil

from . import ai_tracker, token_usage

ROOT = Path(__file__).resolve().parents[1]
HOSTNAME = socket.gethostname()
CPU_LOGICAL = psutil.cpu_count(logical=True) or 0
CPU_PHYSICAL = psutil.cpu_count(logical=False) or 0
SYSTEM_DRIVE = os.environ.get('SystemDrive', 'C:') + '\\'


def local_lan_ip():
    """Return primary private IPv4 address (e.g. 192.168.1.245), fallback 127.0.0.1."""
    candidates = []
    try:
        for iface, addrs in psutil.net_if_addrs().items():
            for a in addrs:
                if a.family == socket.AF_INET:
                    ip = a.address
                    try:
                        obj = ipaddress.ip_address(ip)
                        if obj.is_private and not obj.is_loopback and not obj.is_link_local:
                            score = 0 if ('vethernet' in iface.lower() or 'wsl' in iface.lower() or 'docker' in iface.lower()) else 1
                            candidates.append((score, ip))
                    except ValueError:
                        continue
    except Exception:
        pass
    if candidates:
        candidates.sort(key=lambda x: (-x[0], x[1]))
        return candidates[0][1]
    return '127.0.0.1'


def short_ip(ip):
    parts = str(ip or '').split('.')
    return f'.{parts[-1]}' if len(parts) == 4 else str(ip or '--')

# Warm up psutil CPU delta counter once on import.
psutil.cpu_percent(interval=None)

local_ai = ai_tracker.AiTracker(apps=('antigravity',))

_last_net = None
_last_disk = None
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


def read_display():
    """Return primary display resolution and refresh rate (Hz) via Win32 API."""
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
            'vram': {
                'used': int(mem.used),
                'total': int(mem.total),
                'percent': pct,
            },
        }
    except Exception:
        return None


def sample():
    """Collect a single lightweight snapshot of Windows resource and AI metrics."""
    global _last_net, _last_disk

    now = time.monotonic()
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
    lan_ip = local_lan_ip()

    data = {
        'online': True,
        'host': HOSTNAME,
        'ip': lan_ip,
        'shortIp': short_ip(lan_ip),
        'cpu': int(cpu),
        'cpuCores': CPU_LOGICAL,
        'cpuPhysical': CPU_PHYSICAL,
        'cpuFreq': cpu_freq,
        'ram': {
            'used': int(ram_used),
            'total': int(ram.total),
            'percent': int(ram_pct),
        },
        'diskRead': round(disk_read),
        'diskWrite': round(disk_write),
        'netDown': round(net_down),
        'netUp': round(net_up),
        'uptime': int(max(0, time.time() - psutil.boot_time())),
        'bootTime': boot['label'],
        'bootTs': boot['ts'],
        'ai': local_ai.snapshot(),
        'tokens': token_usage.snapshot(),
    }

    display = read_display()
    if display is not None:
        data['display'] = display

    gpu = _read_gpu()
    if gpu is not None:
        data['gpu'] = gpu

    return data
