import asyncio
import ctypes
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

import psutil
import pynvml as nv
from pycaw.pycaw import AudioUtilities
from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as Manager

RESOURCES = Path(__file__).resolve().parents[1]
ROOT = Path(sys.executable).resolve().parent if getattr(sys,'frozen',False) else RESOURCES
APPS = json.loads((ROOT/'apps.json').read_text(encoding='utf-8-sig'))
KEYS = {'next':176, 'prev':177, 'play':179}
manager = None
gpu = None
last = None
try:
    nv.nvmlInit()
    gpu = nv.nvmlDeviceGetHandleByIndex(0)
except nv.NVMLError:
    pass


def catalog():
    items = APPS.copy()
    for link in (ROOT/'shortcuts').glob('*.lnk'):
        key = 'delta' if link.stem in ('三角洲行动','delta_force') else link.stem
        items[key] = str(link)
    return items


def launch(key):
    target = catalog().get(key)
    if not target:
        raise FileNotFoundError
    if target.startswith('shell:AppsFolder'):
        import subprocess
        subprocess.Popen([os.path.join(os.environ['SystemRoot'],'explorer.exe'),target])
    elif target.startswith('https://'):
        os.startfile(target)
    else:
        path = ROOT / target
        if not path.is_file():
            raise FileNotFoundError
        os.startfile(str(path), cwd=str(path.parent))


def control(key, value):
    if key in KEYS:
        code = KEYS[key]
        ctypes.windll.user32.keybd_event(code,0,0,0)
        ctypes.windll.user32.keybd_event(code,0,2,0)
    elif key in ('mute','volume'):
        audio = AudioUtilities.GetSpeakers().EndpointVolume
        if key == 'mute':
            audio.SetMute(not audio.GetMute(),None)
        else:
            audio.SetMasterVolumeLevelScalar(value/100,None)
    elif key == 'lock':
        if not ctypes.windll.user32.LockWorkStation():
            raise OSError
    elif key == 'sleep':
        if not ctypes.windll.powrprof.SetSuspendState(False,False,False):
            raise OSError
    else:
        raise KeyError


def cpu_temp():
    def find(node):
        if node.get('Text') in ('CPU Package','Core (Tctl/Tdie)','CPU Core') and '°C' in node.get('Value',''):
            return round(float(node['Value'].split()[0].replace(',','.')))
        for child in node.get('Children',[]):
            val = find(child)
            if val is not None:
                return val
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open('http://127.0.0.1:8085/data.json',timeout=.45) as response:
            return find(json.load(response))
    except Exception:
        return None


def timeline(info, line, playback):
    playing = playback.playback_status.value == 4
    pos = line.position.total_seconds()
    duration = max(0,int(line.end_time.total_seconds()))
    if playing and duration and line.last_updated_time.year >= 2000:
        delta = time.time()-line.last_updated_time.timestamp()
        pos += max(0,delta)*(playback.playback_rate or 1)
    return dict(title=info.title or '电脑媒体',artist=info.artist,playing=playing,
                position=max(0,min(int(pos),duration)),duration=duration)


async def media():
    global manager
    try:
        if manager is None:
            manager = await Manager.request_async()
        session = manager.get_current_session()
        if not session:
            return
        info = await session.try_get_media_properties_async()
        line = session.get_timeline_properties()
        return timeline(info,line,session.get_playback_info())
    except PermissionError:
        manager = None
        return dict(title='无法读取媒体',artist='请检查 Windows 媒体权限')
    except Exception:
        manager = None
        return dict(title='媒体读取失败',artist='正在重试')


async def sample():
    global last
    ram = psutil.virtual_memory()
    net = psutil.net_io_counters()
    now = time.monotonic()
    data = dict(cpu=round(psutil.cpu_percent()),ram=[ram.total-ram.available, ram.total],
                uptime=int(time.time()-psutil.boot_time()))
    if last:
        for key, count, prev in [('down',net.bytes_recv,last[1]),('up',net.bytes_sent,last[2])]:
            data[key] = max(0,(count-prev)/max(.01,now-last[0]))
    last = (now,net.bytes_recv,net.bytes_sent)
    if gpu:
        try:
            data['gpu'] = nv.nvmlDeviceGetUtilizationRates(gpu).gpu
            vram = nv.nvmlDeviceGetMemoryInfo(gpu)
            data['vram'] = [vram.used,vram.total]
            data['gpuTemp'] = nv.nvmlDeviceGetTemperature(gpu,nv.NVML_TEMPERATURE_GPU)
        except nv.NVMLError:
            pass
    try:
        volume = AudioUtilities.GetSpeakers().EndpointVolume
        data.update(volume=round(volume.GetMasterVolumeLevelScalar()*100), muted=bool(volume.GetMute()))
    except Exception:
        pass
    data['cpuTemp'] = await asyncio.to_thread(cpu_temp)
    try:
        data['media'] = await asyncio.wait_for(media(),1)
    except TimeoutError:
        data['media']=dict(title='媒体读取超时',artist='正在重试')
    return data
