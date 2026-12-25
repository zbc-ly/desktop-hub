"""Windows system tray launcher for Desktop Hub Office (USB adb reverse)."""
import argparse
import asyncio
import logging
import os
import socket
import sys
import threading
from logging.handlers import RotatingFileHandler
from pathlib import Path

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s %(levelname)s %(message)s',
    handlers=[RotatingFileHandler(ROOT / 'tray.log', maxBytes=512000, backupCount=2, encoding='utf-8')],
)
sys.excepthook = lambda *exc: logging.error('Desktop Hub Office exception', exc_info=exc)

import pystray
import uvicorn
import win32con as C
import win32gui
from PIL import Image, ImageDraw

from server import main

STATUS_LABELS = {
    'connected': '已连接（USB 隧道就绪）',
    'disconnected': '未检测到手机（请检查数据线与 USB 调试）',
    'unauthorized': '待授权（请在手机上点击“允许 USB 调试”）',
    'offline': '设备离线（请重新插拔数据线）',
    'missing': '未找到 adb.exe（可放入 platform-tools/ 目录）',
    'error': '隧道异常',
}


def load_icon():
    ico = ROOT / 'server' / 'hub.ico'
    if ico.is_file():
        return Image.open(ico)
    im = Image.new('RGB', (64, 64), '#0d1014')
    draw = ImageDraw.Draw(im)
    for x in (8, 22, 36):
        draw.polygon([(x, 48), (x + 14, 16), (x + 22, 16), (x + 8, 48)], fill='#3ef08e')
    return im


def show_status(port):
    adb = main.guard.snapshot()
    label = STATUS_LABELS.get(adb.get('status'), adb.get('status', '未知'))
    lines = [
        f'本机地址：http://127.0.0.1:{port}/',
        f'USB 状态：{label}',
    ]
    if adb.get('serial'):
        lines.append(f'设备序列号：{adb["serial"]}')
    if adb.get('error'):
        lines.append(f'详情：{adb["error"]}')
    lines.append('')
    lines.append('仅监听 127.0.0.1，不暴露公司局域网端口。')
    win32gui.MessageBox(0, '\n'.join(lines), 'Desktop Hub · 工位监控', C.MB_TOPMOST)


def open_on_phone():
    def worker():
        state = main.guard.reconnect(open_browser=True)
        if state.get('status') != 'connected':
            msg = state.get('error') or STATUS_LABELS.get(state.get('status'), '连接失败')
            win32gui.MessageBox(0, msg, 'Desktop Hub · 拉起手机失败', C.MB_ICONWARNING | C.MB_TOPMOST)
    threading.Thread(target=worker, daemon=True).start()


async def run(port, use_adb=True, auto_open=True):
    main.configure_guard(port=port, auto_open=auto_open)
    if use_adb:
        main.guard.start()

    server = uvicorn.Server(
        uvicorn.Config(
            main.app,
            host='127.0.0.1',
            port=port,
            proxy_headers=False,
            log_config=None,
            access_log=False,
            ws='websockets-sansio',
            timeout_graceful_shutdown=3,
        )
    )

    def stop():
        server.should_exit = True

    item = pystray.MenuItem
    icon = pystray.Icon(
        'Desktop Hub Office',
        load_icon(),
        f'Desktop Hub · 工位监控 (127.0.0.1:{port})',
        pystray.Menu(
            item('查看 USB 连接状态', lambda: show_status(port), default=True),
            item('重新拉起手机页面', open_on_phone),
            item('在本机浏览器打开', lambda: os.startfile(f'http://127.0.0.1:{port}/')),
            item('退出中控台', stop),
        ),
    )

    thread = threading.Thread(target=icon.run, daemon=True)
    thread.start()
    logging.info('Desktop Hub Office started on 127.0.0.1:%d (adb=%s)', port, use_adb)
    try:
        await server.serve()
    finally:
        main.guard.stop()
        icon.stop()
        thread.join(3)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Desktop Hub Office Tray Launcher')
    parser.add_argument('--port', type=int, default=main.DEFAULT_PORT)
    parser.add_argument('--no-adb', action='store_true')
    parser.add_argument('--no-auto-open', action='store_true')
    args = parser.parse_args()

    with socket.socket() as probe:
        try:
            probe.bind(('127.0.0.1', args.port))
        except OSError:
            win32gui.MessageBox(
                0,
                f'127.0.0.1:{args.port} 端口已占用。如果工位监控已在运行，请查看右下角托盘图标。',
                'Desktop Hub · 工位监控',
                C.MB_ICONINFORMATION,
            )
            sys.exit(0)

    asyncio.run(run(port=args.port, use_adb=not args.no_adb, auto_open=not args.no_auto_open))
