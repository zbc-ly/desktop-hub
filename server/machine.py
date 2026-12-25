"""Lightweight Windows system resource monitor for the office USB console."""
import os
import socket
import time
from pathlib import Path

import psutil

ROOT = Path(__file__).resolve().parents[1]
HOSTNAME = socket.gethostname()
CPU_LOGICAL = psutil.cpu_count(logical=True) or 0
CPU_PHYSICAL = psutil.cpu_count(logical=False) or 0
SYSTEM_DRIVE = os.environ.get('SystemDrive', 'C:') + '\\'

# Warm up psutil CPU delta counter once on import.
psutil.cpu_percent(interval=None)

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
    """Collect a single lightweight snapshot of Windows resource metrics."""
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

    disk_info = None
    try:
        usage = psutil.disk_usage(SYSTEM_DRIVE)
        disk_info = {
            'mount': SYSTEM_DRIVE.rstrip('\\'),
            'used': int(usage.used),
            'total': int(usage.total),
            'percent': round(usage.percent),
        }
    except OSError:
        pass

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

    data = {
        'host': HOSTNAME,
        'cpu': int(cpu),
        'cpuCores': CPU_LOGICAL,
        'cpuPhysical': CPU_PHYSICAL,
        'cpuFreq': cpu_freq,
        'ram': {
            'used': int(ram_used),
            'total': int(ram.total),
            'percent': int(ram_pct),
        },
        'disk': disk_info,
        'diskRead': round(disk_read),
        'diskWrite': round(disk_write),
        'netDown': round(net_down),
        'netUp': round(net_up),
        'uptime': int(max(0, time.time() - psutil.boot_time())),
    }

    gpu = _read_gpu()
    if gpu is not None:
        data['gpu'] = gpu

    return data
