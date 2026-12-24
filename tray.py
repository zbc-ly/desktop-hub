"""Interactive Desktop Hub launcher with a Windows notification area menu."""
import asyncio
import logging
import os
import sys
import threading
from logging.handlers import RotatingFileHandler
from pathlib import Path

resources=Path(__file__).resolve().parent
root=Path(sys.executable).resolve().parent if getattr(sys,'frozen',False) else resources
os.chdir(root)
if not getattr(sys,'frozen',False):
    sys.path.insert(0,str(root))
logging.basicConfig(level=logging.INFO,format='%(asctime)s %(message)s',
                    handlers=[RotatingFileHandler(root/'tray.log',maxBytes=512000,backupCount=2,encoding='utf8')])
sys.excepthook=lambda *exc: logging.error('Desktop Hub exception',exc_info=exc)

import pystray
import uvicorn
import win32gui
import win32con as C
from PIL import Image
from server import main

def connect():
    ips=sorted(main.addresses()-{'localhost','127.0.0.1'})
    urls='\n'.join(f'http://{ip}:8788' for ip in ips) or '请检查电脑网络'
    win32gui.MessageBox(0,urls+'\n\n平板配对码    '+main.pin+'\n\n配对后自动更换。仅在可信家庭网络使用。',
                        'Desktop Hub · 平板连接',C.MB_TOPMOST)

def forget():
    if win32gui.MessageBox(0,'让所有平板重新配对？','Desktop Hub',C.MB_YESNO|C.MB_TOPMOST)==C.IDYES:
        loop.call_soon_threadsafe(main.revoke)

def stop():
    server.should_exit=True

async def run():
    global loop,server
    loop=asyncio.get_running_loop()
    server=uvicorn.Server(uvicorn.Config(main.app,host='0.0.0.0',port=8788,proxy_headers=False,
        log_config=None,access_log=False,ws='websockets-sansio',timeout_graceful_shutdown=4))
    item=pystray.MenuItem
    icon=pystray.Icon('Desktop Hub',Image.open(resources/'web/dist/hub-192.png'),'Desktop Hub · 点击查看配对码',
        pystray.Menu(item('平板地址和配对码',connect,default=True),
                     item('打开中控台',lambda:os.startfile('http://127.0.0.1:8788/')),
                     item('取消所有平板配对',forget),item('退出中控台',stop)))
    thread=threading.Thread(target=icon.run,daemon=True)
    thread.start()
    logging.info('Desktop Hub admin=%s',main.admin)
    try:
        await server.serve()
    finally:
        icon.stop()
        thread.join(3)

async def check():
    config=uvicorn.Config(main.app,log_config=None,ws='websockets-sansio')
    config.load()
    Image.open(resources/'web/dist/hub-192.png').verify()
    for name in ('index.html','desktop-hub.apk'):
        if not (resources/'web/dist'/name).is_file():
            raise FileNotFoundError(name)
    sample=await main.machine.sample()
    logging.info('EXE check: fields=%s apps=%s marks=%s audio=%s',list(sample),
                 len(main.machine.catalog()),list(main.wegame.MARKS),(root/'launch.wav').is_file())

if __name__=='__main__':
    import multiprocessing
    multiprocessing.freeze_support()
    if '--check' in sys.argv:
        asyncio.run(check())
    else:
        import socket
        with socket.socket() as probe:
            try:
                probe.bind(('0.0.0.0',8788))
            except OSError:
                win32gui.MessageBox(0,'8788 端口已占用。如果中控台正在运行，请点击托盘绿色图标查看配对码。','Desktop Hub',C.MB_ICONINFORMATION)
                sys.exit(0)
        asyncio.run(run())
