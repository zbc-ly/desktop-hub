"""Focus an existing Antigravity/Codex window (including tray-hidden) or launch cleanly."""
import ctypes
import ctypes.wintypes
import os
import subprocess
import time
from pathlib import Path

import psutil

ALLOWED_APPS = {'antigravity', 'codex'}
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
DETACHED_FLAGS = (
    getattr(subprocess, 'DETACHED_PROCESS', 0x00000008)
    | getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0x00000200)
)

_cooldowns = {}
_appid_cache = {}

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
SW_RESTORE = 9
SW_SHOW = 5
HWND_TOPMOST = -1
HWND_NOTOPMOST = -2
SWP_NOMOVE = 0x0002
SWP_NOSIZE = 0x0001
SWP_SHOWWINDOW = 0x0040
VK_MENU = 0x12
VK_LWIN = 0x5B
VK_D = 0x44
KEYEVENTF_KEYUP = 0x0002


def _window_title(hwnd):
    length = user32.GetWindowTextLengthW(hwnd)
    if length <= 0:
        return ''
    buf = ctypes.create_unicode_buffer(length + 1)
    user32.GetWindowTextW(hwnd, buf, length + 1)
    return buf.value.strip()


def _window_class(hwnd):
    buf = ctypes.create_unicode_buffer(128)
    length = user32.GetClassNameW(hwnd, buf, 128)
    return buf.value[:length] if length > 0 else ''


def _window_pid(hwnd):
    pid = ctypes.c_ulong(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return int(pid.value)


def _match_process(app_id, proc_name):
    if app_id == 'antigravity':
        return proc_name == 'antigravity.exe'
    if app_id == 'codex':
        return proc_name == 'codex.exe'
    return False


def _find_window(app_id, include_hidden=False):
    """Find main top-level window for Antigravity or Codex.

    When include_hidden=True, also detects Electron/Chromium main windows hidden
    to the Windows notification area (system tray) so we restore them directly
    without spawning or restarting the app.
    """
    matches = []

    def callback(hwnd, _lparam):
        visible = bool(user32.IsWindowVisible(hwnd))
        if not visible and not include_hidden:
            return True

        title = _window_title(hwnd)
        if title and 'desktop hub' in title.lower():
            return True

        pid = _window_pid(hwnd)
        proc_name = ''
        try:
            proc_name = (psutil.Process(pid).name() or '').lower()
        except Exception:
            pass

        cls = _window_class(hwnd)
        exact_proc = _match_process(app_id, proc_name)

        if not visible:
            # Tray-hidden main windows for Electron/Chromium apps use Chrome_WidgetWin_1
            # and have a non-empty title or substantial saved window rect.
            if not exact_proc or cls != 'Chrome_WidgetWin_1':
                return True
            rect = ctypes.wintypes.RECT()
            user32.GetWindowRect(hwnd, ctypes.byref(rect))
            w = max(0, rect.right - rect.left)
            h = max(0, rect.bottom - rect.top)
            area = w * h
            if not title and (w < 300 or h < 200):
                return True
            matches.append((1 if title else 0, area, hwnd))
            return True

        if not title:
            return True

        matched = exact_proc
        if not matched and app_id == 'antigravity':
            matched = 'antigravity' in title.lower()
        elif not matched and app_id == 'codex':
            matched = title.lower() == 'codex' or title.lower().startswith('codex ')

        if matched:
            rect = ctypes.wintypes.RECT()
            user32.GetWindowRect(hwnd, ctypes.byref(rect))
            area = max(0, rect.right - rect.left) * max(0, rect.bottom - rect.top)
            if user32.IsIconic(hwnd) or area >= 10000:
                matches.append((1 if exact_proc else 0, area, hwnd))
        return True

    user32.EnumWindows(WNDENUMPROC(callback), 0)
    if not matches:
        return None
    matches.sort(reverse=True)
    return matches[0][2]


def _bring_to_front(hwnd):
    if user32.IsIconic(hwnd) or not user32.IsWindowVisible(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
    else:
        user32.ShowWindow(hwnd, SW_SHOW)

    fg = user32.GetForegroundWindow()
    cur_tid = kernel32.GetCurrentThreadId()
    fg_tid = user32.GetWindowThreadProcessId(fg, None) if fg else 0
    tgt_tid = user32.GetWindowThreadProcessId(hwnd, None)

    attached_fg = False
    attached_tgt = False
    try:
        # Tap Alt once to bypass Windows foreground lock so the window actually pops to top layer
        user32.keybd_event(VK_MENU, 0, 0, 0)
        user32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)
        if fg_tid and fg_tid != cur_tid:
            attached_fg = bool(user32.AttachThreadInput(cur_tid, fg_tid, True))
        if tgt_tid and tgt_tid != cur_tid:
            attached_tgt = bool(user32.AttachThreadInput(cur_tid, tgt_tid, True))

        user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
        user32.SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
        user32.BringWindowToTop(hwnd)
        user32.SetForegroundWindow(hwnd)
    finally:
        if attached_tgt:
            user32.AttachThreadInput(cur_tid, tgt_tid, False)
        if attached_fg:
            user32.AttachThreadInput(cur_tid, fg_tid, False)


def show_desktop():
    """Toggle Windows Show Desktop (Win+D) to bring desktop to the top layer."""
    now = time.monotonic()
    if now - _cooldowns.get('_desktop', -10.0) < 0.6:
        return {'ok': True, 'message': '已切换显示桌面'}
    _cooldowns['_desktop'] = now
    user32.keybd_event(VK_LWIN, 0, 0, 0)
    user32.keybd_event(VK_D, 0, 0, 0)
    user32.keybd_event(VK_D, 0, KEYEVENTF_KEYUP, 0)
    user32.keybd_event(VK_LWIN, 0, KEYEVENTF_KEYUP, 0)
    return {'ok': True, 'message': '已切换显示桌面'}


def _is_process_running(app_id):
    target = 'antigravity.exe' if app_id == 'antigravity' else 'codex.exe'
    try:
        for proc in psutil.process_iter(['name']):
            if (proc.info.get('name') or '').lower() == target:
                return True
    except Exception:
        pass
    return False


def _spawn_detached(target):
    """Launch an executable or shortcut completely detached from our console."""
    p = Path(target)
    if p.suffix.lower() == '.exe':
        subprocess.Popen(
            [str(p)],
            cwd=str(p.parent),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            creationflags=DETACHED_FLAGS,
        )
    else:
        explorer = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'explorer.exe')
        subprocess.Popen(
            [explorer, str(p)],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
            creationflags=DETACHED_FLAGS,
        )


def _find_exe_or_shortcut(app_id):
    local_app = Path(os.environ.get('LOCALAPPDATA', ''))
    roaming_app = Path(os.environ.get('APPDATA', ''))
    prog_data = Path(os.environ.get('PROGRAMDATA', r'C:\ProgramData'))
    desktop = Path.home() / 'Desktop'

    if app_id == 'antigravity':
        candidates = [
            local_app / 'Programs' / 'antigravity' / 'Antigravity.exe',
            local_app / 'antigravity' / 'Antigravity.exe',
        ]
        keywords = ('antigravity',)
    else:
        candidates = [
            local_app / 'Programs' / 'Codex' / 'Codex.exe',
            local_app / 'Programs' / 'OpenAI Codex' / 'Codex.exe',
            local_app / 'Codex' / 'Codex.exe',
        ]
        keywords = ('codex',)

    for c in candidates:
        if c.is_file():
            return str(c)

    search_dirs = [
        desktop,
        roaming_app / 'Microsoft' / 'Windows' / 'Start Menu' / 'Programs',
        prog_data / 'Microsoft' / 'Windows' / 'Start Menu' / 'Programs',
    ]
    for folder in search_dirs:
        if not folder.exists():
            continue
        try:
            for lnk in folder.rglob('*.lnk'):
                low = lnk.stem.lower()
                if any(k in low for k in keywords) and 'uninstall' not in low:
                    return str(lnk)
        except OSError:
            continue
    return None


def _launch_start_app(app_id):
    """Activate or launch Microsoft Store / MSIX app (e.g. OpenAI.Codex_*)."""
    cached = _appid_cache.get(app_id)
    if not cached:
        if app_id == 'codex':
            cond = "$_.AppID -imatch 'OpenAI\\.Codex' -or $_.AppID -imatch 'Codex' -or $_.Name -imatch 'Codex'"
        else:
            cond = "$_.Name -imatch 'Antigravity' -or $_.AppID -imatch 'Antigravity'"
        ps = f"$app = Get-StartApps | Where-Object {{ {cond} }} | Select-Object -First 1; if ($app) {{ Write-Output $app.AppID }}"
        try:
            res = subprocess.run(
                ['powershell', '-NoProfile', '-Command', ps],
                capture_output=True,
                text=True,
                encoding='utf-8',
                errors='replace',
                timeout=8.0,
                creationflags=NO_WINDOW,
            )
            lines = [ln.strip() for ln in (res.stdout or '').splitlines() if ln.strip()]
            if lines:
                cached = lines[0]
                _appid_cache[app_id] = cached
        except Exception:
            pass
    if cached:
        try:
            explorer = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'explorer.exe')
            subprocess.Popen(
                [explorer, f'shell:AppsFolder\\{cached}'],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=True,
                creationflags=DETACHED_FLAGS,
            )
            return True
        except Exception:
            pass
    return False


def focus_or_launch(app_id, custom_path=''):
    """Bring Antigravity or Codex window to front (including from tray), or launch if not running."""
    app_id = str(app_id or '').strip().lower()
    if app_id not in ALLOWED_APPS:
        return {'ok': False, 'message': '不支持的应用'}

    now = time.monotonic()
    if now - _cooldowns.get(app_id, -10.0) < 1.2:
        return {'ok': True, 'action': 'cooldown', 'message': '已发送切换指令'}
    _cooldowns[app_id] = now

    label = 'Antigravity' if app_id == 'antigravity' else 'ChatGPT'

    # 1. Focus visible or taskbar-minimized window directly
    hwnd = _find_window(app_id, include_hidden=False)
    if hwnd:
        _bring_to_front(hwnd)
        return {'ok': True, 'action': 'focused', 'message': f'已切到 {label}'}

    # 2. Restore window hidden to system tray WITHOUT spawning/restarting a new process
    hidden_hwnd = _find_window(app_id, include_hidden=True)
    if hidden_hwnd:
        _bring_to_front(hidden_hwnd)
        return {'ok': True, 'action': 'restored', 'message': f'已从托盘打开 {label}'}

    # 3. For MSIX Codex running in tray without standard window handle, Shell AppsFolder activates single instance
    if app_id == 'codex' and _launch_start_app('codex'):
        action = 'activated' if _is_process_running('codex') else 'launched'
        return {'ok': True, 'action': action, 'message': f'已打开 {label}'}

    # 4. Never blind-relaunch Antigravity if it is already running in background
    if _is_process_running(app_id):
        return {'ok': False, 'message': f'{label} 已在后台运行，未找到可置前窗口'}

    # 5. Not running at all -> launch cleanly detached from console
    target = custom_path.strip() if custom_path else ''
    if not target or not Path(target).is_file():
        target = _find_exe_or_shortcut(app_id)
    if target:
        _spawn_detached(target)
        return {'ok': True, 'action': 'launched', 'message': f'正在启动 {label}'}

    if _launch_start_app(app_id):
        return {'ok': True, 'action': 'launched', 'message': f'正在启动 {label}'}

    return {'ok': False, 'message': f'未找到 {label} 安装路径'}
