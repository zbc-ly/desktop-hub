import asyncio
import ctypes
import logging
import sys
import hashlib
import sqlite3
from contextlib import closing
import os
from pathlib import Path
import psutil
import secrets
import socket
import time

from collections import deque
from ipaddress import ip_address
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from . import machine, wegame

app = FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
admin=bool(ctypes.windll.shell32.IsUserAnAdmin())
pin = str(secrets.randbelow(900000)+100000)
database = Path(os.environ['LOCALAPPDATA'])/'DesktopHub'/'devices.db'

def devices():
    database.parent.mkdir(exist_ok=True)
    db=sqlite3.connect(database)
    db.execute('CREATE TABLE IF NOT EXISTS paired (hash TEXT PRIMARY KEY, expires INTEGER)')
    return db

def remember(token):
    with closing(devices()) as db, db:
        db.execute('DELETE FROM paired WHERE expires<=unixepoch()')
        db.execute('INSERT INTO paired VALUES (?,unixepoch()+2592000)',(hashlib.sha256(token.encode()).digest(),))

def paired(conn):
    token=conn.cookies.get('hub')
    if not token:
        return False
    with closing(devices()) as db, db:
        return bool(db.execute('SELECT 1 FROM paired WHERE hash=? AND expires>unixepoch()',
                               (hashlib.sha256(token.encode()).digest(),)).fetchone())

def revoke():
    global pin
    with closing(devices()) as db, db:
        db.execute('DELETE FROM paired')
    pin=str(secrets.randbelow(900000)+100000)
attempts = deque()
cooldowns = {}
gaming = False
snapshot = {}
sampled = 0
guard = asyncio.Lock()
delta_guard = asyncio.Lock()
def addresses():
    return {'localhost','127.0.0.1'} | {a.address for group in psutil.net_if_addrs().values() for a in group
        if a.family==socket.AF_INET and ip_address(a.address).is_private and not ip_address(a.address).is_link_local}


def check_origin(conn):
    host = conn.headers.get('host','')
    scheme = 'https' if conn.url.scheme in ('https','wss') else 'http'
    return host.split(':')[0] in addresses() and conn.headers.get('origin') == f'{scheme}://{host}'


def local(conn):
    return conn.client.host == '127.0.0.1' and conn.url.hostname in ('localhost','127.0.0.1')


def trusted(conn):
    return check_origin(conn) and (local(conn) or paired(conn))


@app.get('/api/launch.wav')
async def launch_music(request: Request):
    if request.url.hostname not in addresses() or not (local(request) or paired(request)):
        raise HTTPException(403)
    path = machine.ROOT / 'launch.wav'
    if not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, media_type='audio/wav', headers={
        'Cache-Control':'private, no-store', 'Cross-Origin-Resource-Policy':'same-origin'
    })


class Command(BaseModel):
    key: str = Field(default='', max_length=128)
    value: int = Field(default=0, ge=0, le=100)
    confirm: bool = False


@app.post('/api/pair')
async def pair(request: Request, body: Command):
    global pin
    if not check_origin(request):
        raise HTTPException(403)
    now = time.monotonic()
    while attempts and now-attempts[0]>60:
        attempts.popleft()
    if len(attempts)>=6:
        raise HTTPException(429,'尝试次数过多，请稍后重试')
    if body.key != pin:
        attempts.append(now)
        raise HTTPException(403,'配对码错误')
    from fastapi.responses import JSONResponse
    response = JSONResponse({'ok':True})
    token = secrets.token_urlsafe(32)
    remember(token)
    response.set_cookie('hub',token,httponly=True,samesite='strict',secure=request.url.scheme=='https',max_age=2592000)
    pin = str(secrets.randbelow(900000)+100000)
    if sys.stdout:
        print('Next PIN:',pin,flush=True)
    return response


@app.post('/api/{action}')
async def command(action: str, request: Request, body: Command):
    global gaming, sampled
    if not trusted(request):
        raise HTTPException(403,'请重新配对')
    try:
        if action == 'detect-delta':
            if delta_guard.locked():
                raise HTTPException(409,'正在检测或启动游戏')
            async with delta_guard:
                message=await asyncio.to_thread(wegame.run,machine.APPS['WeGame'],lambda:machine.launch('delta'),True)
                return {'ok':True,'message':message}
        if action == 'launch':
            if body.key not in machine.catalog():
                raise HTTPException(404,'未配置此快捷方式')
            now = time.monotonic()
            if now-cooldowns.get(body.key,-10)<3:
                raise HTTPException(429,'请勿重复启动')
            cooldowns[body.key] = now
            if body.key=='delta':
                if delta_guard.locked():
                    raise HTTPException(409,'正在启动三角洲，请等待上一次操作完成')
                async with delta_guard:
                    message = await asyncio.to_thread(wegame.run,machine.APPS['WeGame'],lambda:machine.launch('delta'))
                    return {'ok':True,'message':message}
            await asyncio.to_thread(machine.launch,body.key)
        elif action == 'mode':
            gaming = bool(body.value)
        else:
            if action in ('sleep','lock') and not body.confirm:
                raise HTTPException(409,'需要二次确认')
            machine.control(action,body.value)
        sampled = 0
        return {'ok':True}
    except wegame.LaunchError as exc:
        raise HTTPException(409,str(exc))
    except KeyError:
        raise HTTPException(404,'未知操作')
    except FileNotFoundError:
        raise HTTPException(409,'请将三角洲快捷方式放入 shortcuts/delta.lnk' if body.key=='delta' else '请在 apps.json 检查程序路径')
    except HTTPException:
        raise
    except Exception:
        wegame.log.exception('Command failed: %s',action)
        raise HTTPException(503,'Windows 无法执行此操作，请检查设备和权限')


@app.websocket('/ws')
async def stream(ws: WebSocket):
    global snapshot,sampled
    if not check_origin(ws):
        return await ws.close()
    await ws.accept()
    if not trusted(ws):
        return await ws.close(code=4401)
    try:
        while True:
            if not local(ws) and not paired(ws):
                return await ws.close(code=4401)
            async with guard:
                if time.monotonic()-sampled >= (5 if gaming else 2):
                    snapshot = await machine.sample()
                    sampled = time.monotonic()
            await ws.send_json(dict(**snapshot,gaming=gaming,apps=list(machine.catalog()),stamp=sampled,admin=admin))
            await asyncio.sleep(1)
    except (OSError,RuntimeError,WebSocketDisconnect):
        pass


@app.get('/desktop-hub.apk')
def apk():
    return FileResponse(machine.RESOURCES/'web/dist/desktop-hub.apk',media_type='application/vnd.android.package-archive',
                        filename='desktop-hub.apk',headers={'Cache-Control':'no-store'})

app.mount('/', StaticFiles(directory=machine.RESOURCES/'web/dist',html=True))

if __name__=='__main__':
    import argparse
    import uvicorn
    parser = argparse.ArgumentParser()
    parser.add_argument('--lan',action='store_true')
    parser.add_argument('--port',type=int,default=8787)
    parser.add_argument('--cert')
    parser.add_argument('--key')
    args = parser.parse_args()
    print('Desktop Hub |', 'Administrator' if admin else 'Standard user', flush=True)
    diagnostics=logging.FileHandler(machine.ROOT/'wegame-status.log',encoding='utf8')
    diagnostics.setFormatter(logging.Formatter('%(asctime)s %(message)s'))
    wegame.log=logging.getLogger('desktop_hub.wegame')
    wegame.log.setLevel(logging.INFO)
    wegame.log.addHandler(diagnostics)
    wegame.log.info('port=%d admin=%s',args.port,admin)
    for addr in sorted(addresses()):
        if addr=='127.0.0.1' or (args.lan and addr!='localhost' and ip_address(addr).is_private):
            print(f'{"https" if args.cert else "http"}://{addr}:{args.port}')
    if args.lan:
        print('Tablet PIN:',pin,flush=True)
    uvicorn.run(app,host='0.0.0.0' if args.lan else '127.0.0.1',port=args.port,
                proxy_headers=False,ssl_certfile=args.cert,ssl_keyfile=args.key,ws='websockets-sansio')
