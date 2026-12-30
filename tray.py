"""Windows system tray launcher for Desktop Hub Office (USB adb reverse).

Handles Windows shutdown, logoff, sleep, and wake events so the wired phone
screen automatically turns on when the PC boots/wakes and turns off immediately
when the PC shuts down or sleeps.
"""
import argparse
import asyncio
import ctypes
import logging
import os
import socket
import sys
import threading
import time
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
import win32api
import win32con as C
import win32gui
from PIL import Image, ImageDraw

from server import audio_bridge, autostart, main, token_usage

AUTOSTART_NAME = 'DesktopHubOffice'
LEGACY_SHORTCUT = autostart.legacy_startup_shortcut('Desktop Hub Office.lnk')

PBT_APMSUSPEND = 0x0004
PBT_APMRESUMESUSPEND = 0x0007
PBT_APMRESUMEAUTOMATIC = 0x0012
WM_WTSSESSION_CHANGE = 0x02B1
WTS_SESSION_LOCK = 0x7
WTS_SESSION_UNLOCK = 0x8
NOTIFY_FOR_THIS_SESSION = 0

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


_dialog_lock = threading.Lock()


def _msgbox_async(text, title, flags=C.MB_ICONINFORMATION | C.MB_SETFOREGROUND):
    def worker():
        if not _dialog_lock.acquire(blocking=False):
            return
        try:
            win32gui.MessageBox(0, str(text), str(title), int(flags))
        finally:
            _dialog_lock.release()

    threading.Thread(target=worker, name='tray-dialog', daemon=True).start()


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
    lines.append('开机/解锁/唤醒自动亮屏打开，锁屏/关机/休眠自动熄屏。')
    _msgbox_async('\n'.join(lines), 'Desktop Hub · 工位监控')


def wake_phone():
    def worker():
        state = main.guard.reconnect(open_browser=True)
        if state.get('status') != 'connected':
            msg = state.get('error') or STATUS_LABELS.get(state.get('status'), '连接失败')
            _msgbox_async(msg, 'Desktop Hub · 拉起手机失败', C.MB_ICONWARNING | C.MB_SETFOREGROUND)
    threading.Thread(target=worker, daemon=True).start()


def sleep_phone_now():
    threading.Thread(target=main.guard.sleep_phone, daemon=True).start()


class PowerWatcher:
    """Hidden Win32 window listening for PC lock, unlock, shutdown, logoff, suspend, and resume."""

    def __init__(self, on_sleep, on_wake, on_shutdown):
        self._on_sleep = on_sleep
        self._on_wake = on_wake
        self._on_shutdown = on_shutdown
        self._hwnd = None
        self._thread = None
        self._wts_registered = False

    def start(self):
        # Ensure Windows notifies us BEFORE killing background processes like adb.exe during shutdown
        try:
            ctypes.windll.kernel32.SetProcessShutdownParameters(0x3FF, 0)
        except Exception:
            pass
        self._thread = threading.Thread(target=self._run, name='power-watcher', daemon=True)
        self._thread.start()

    def _safe_sleep(self, reason):
        logging.info('%s -> sleeping phone', reason)
        try:
            self._on_sleep()
        except Exception:
            logging.exception('Error sleeping phone on %s', reason)

    def _wndproc(self, hwnd, msg, wparam, lparam):
        if msg == C.WM_QUERYENDSESSION:
            try:
                ctypes.windll.user32.ShutdownBlockReasonCreate(hwnd, '正在熄灭手机副屏…')
            except Exception:
                pass
            self._safe_sleep('Windows shutdown/logoff (WM_QUERYENDSESSION)')
            try:
                ctypes.windll.user32.ShutdownBlockReasonDestroy(hwnd)
            except Exception:
                pass
            return 1
        if msg == C.WM_ENDSESSION:
            if wparam:
                logging.info('Windows session ending (WM_ENDSESSION)')
                self._on_shutdown()
            return 0
        if msg == WM_WTSSESSION_CHANGE:
            if wparam == WTS_SESSION_LOCK:
                threading.Thread(target=self._safe_sleep, args=('Windows locked (Win+L)',), daemon=True).start()
            elif wparam == WTS_SESSION_UNLOCK:
                logging.info('Windows unlocked -> waking phone')
                threading.Thread(target=self._on_wake, daemon=True).start()
            return 0
        if msg == C.WM_POWERBROADCAST:
            if wparam == PBT_APMSUSPEND:
                self._safe_sleep('Windows suspending (PBT_APMSUSPEND)')
            elif wparam in (PBT_APMRESUMESUSPEND, PBT_APMRESUMEAUTOMATIC):
                logging.info('Windows resumed -> waking phone')
                threading.Thread(target=self._on_wake, daemon=True).start()
            return 1
        return win32gui.DefWindowProc(hwnd, msg, wparam, lparam)

    def _run(self):
        wc = win32gui.WNDCLASS()
        wc.hInstance = win32api.GetModuleHandle(None)
        wc.lpszClassName = f'DesktopHubPowerWatcher_{os.getpid()}'
        wc.lpfnWndProc = self._wndproc
        try:
            atom = win32gui.RegisterClass(wc)
            self._hwnd = win32gui.CreateWindow(
                atom, 'DesktopHubPowerWatcher', 0, 0, 0, 0, 0, 0, 0, wc.hInstance, None
            )
            try:
                ok = ctypes.windll.wtsapi32.WTSRegisterSessionNotification(self._hwnd, NOTIFY_FOR_THIS_SESSION)
                self._wts_registered = bool(ok)
                logging.info('WTSRegisterSessionNotification registered=%s', self._wts_registered)
            except Exception:
                logging.warning('Failed to register WTS session lock notification')
            win32gui.PumpMessages()
        except Exception:
            logging.exception('PowerWatcher failed')
        finally:
            if self._wts_registered and self._hwnd:
                try:
                    ctypes.windll.wtsapi32.WTSUnRegisterSessionNotification(self._hwnd)
                except Exception:
                    pass

    def stop(self):
        if self._hwnd:
            try:
                win32gui.PostMessage(self._hwnd, C.WM_QUIT, 0, 0)
            except Exception:
                pass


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

    def stop_with_sleep():
        if use_adb:
            main.guard.sleep_phone()
        server.should_exit = True

    def on_wake_resume():
        if use_adb:
            time.sleep(0.6)
            main.guard.reconnect(open_browser=True)

    watcher = PowerWatcher(
        on_sleep=lambda: main.guard.sleep_phone() if use_adb else None,
        on_wake=on_wake_resume,
        on_shutdown=lambda: setattr(server, 'should_exit', True),
    )
    watcher.start()

    def _autostart_cmd():
        pyw = ROOT / '.venv' / 'Scripts' / 'pythonw.exe'
        exe = pyw if pyw.is_file() else Path(sys.executable).resolve()
        return f'"{exe}" "{ROOT / "tray.py"}"'

    def _toggle_autostart(tray_icon, _item):
        want = not autostart.is_enabled(AUTOSTART_NAME, LEGACY_SHORTCUT)
        try:
            autostart.set_enabled(AUTOSTART_NAME, _autostart_cmd(), want, LEGACY_SHORTCUT)
            logging.info('Desktop Hub Office autostart set to %s', want)
            tray_icon.update_menu()
        except Exception as exc:
            logging.exception('Failed to toggle autostart')
            _msgbox_async(f'设置开机自启动失败：{exc}', 'Desktop Hub · 工位监控', C.MB_ICONWARNING | C.MB_SETFOREGROUND)

    def _refresh_tokens():
        threading.Thread(target=lambda: token_usage.snapshot(force=True), daemon=True).start()

    item = pystray.MenuItem
    icon = pystray.Icon(
        'Desktop Hub Office',
        load_icon(),
        f'Desktop Hub · 工位监控 (127.0.0.1:{port})',
        pystray.Menu(
            item('查看 USB 连接状态', lambda: show_status(port), default=True),
            item('唤醒并打开手机全屏', wake_phone),
            item('立即熄灭手机屏幕', sleep_phone_now),
            item('立即刷新 Token 统计', _refresh_tokens),
            item(
                '开机自启动',
                _toggle_autostart,
                checked=lambda _item: autostart.is_enabled(AUTOSTART_NAME, LEGACY_SHORTCUT),
            ),
            item('在本机浏览器打开', lambda: os.startfile(f'http://127.0.0.1:{port}/')),
            pystray.Menu.SEPARATOR,
            item('退出中控台（同时熄屏）', stop_with_sleep),
        ),
    )

    thread = threading.Thread(target=icon.run, daemon=True)
    thread.start()
    logging.info('Desktop Hub Office started on 127.0.0.1:%d (adb=%s)', port, use_adb)
    try:
        await server.serve()
    finally:
        audio_bridge.bridge.shutdown()
        watcher.stop()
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
