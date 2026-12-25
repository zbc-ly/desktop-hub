"""Windows per-user autostart management via HKCU Run registry key."""
from __future__ import annotations

import os
from pathlib import Path

RUN_KEY_PATH = r'Software\Microsoft\Windows\CurrentVersion\Run'

try:
    import winreg
except ImportError:  # pragma: no cover - non-Windows fallback
    winreg = None


def is_enabled(name: str, legacy_shortcut: Path | None = None) -> bool:
    """Return True if autostart is enabled in HKCU Run or via a legacy Startup .lnk."""
    if winreg is not None:
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY_PATH, 0, winreg.KEY_READ) as key:
                val, _ = winreg.QueryValueEx(key, name)
                if isinstance(val, str) and val.strip():
                    return True
        except FileNotFoundError:
            pass
        except OSError:
            pass
    if legacy_shortcut is not None and legacy_shortcut.is_file():
        return True
    return False


def get_command(name: str) -> str:
    """Return the current HKCU Run command string, or empty string if absent."""
    if winreg is None:
        return ''
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY_PATH, 0, winreg.KEY_READ) as key:
            val, _ = winreg.QueryValueEx(key, name)
            return str(val or '')
    except OSError:
        return ''


def set_enabled(
    name: str,
    command: str,
    enabled: bool,
    legacy_shortcut: Path | None = None,
) -> bool:
    """Enable or disable per-user Windows autostart in HKCU Run."""
    if winreg is None:
        return False
    if enabled:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY_PATH) as key:
            winreg.SetValueEx(key, name, 0, winreg.REG_SZ, command)
        # Clean up legacy Startup shortcut so Windows does not launch twice
        if legacy_shortcut is not None and legacy_shortcut.is_file():
            try:
                legacy_shortcut.unlink()
            except OSError:
                pass
        return True

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY_PATH, 0, winreg.KEY_SET_VALUE) as key:
            winreg.DeleteValue(key, name)
    except FileNotFoundError:
        pass
    if legacy_shortcut is not None and legacy_shortcut.is_file():
        try:
            legacy_shortcut.unlink()
        except OSError:
            pass
    return False


def sync_path_if_enabled(name: str, command: str) -> None:
    """If already enabled in HKCU Run, keep the registered path up to date."""
    if winreg is None:
        return
    current = get_command(name)
    if current and current != command:
        try:
            set_enabled(name, command, True)
        except OSError:
            pass


def legacy_startup_shortcut(filename: str) -> Path:
    appdata = os.environ.get('APPDATA', '')
    return Path(appdata) / 'Microsoft' / 'Windows' / 'Start Menu' / 'Programs' / 'Startup' / filename
