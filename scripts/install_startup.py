"""Install or remove the Windows Startup shortcut for Desktop Hub Office."""
import argparse
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STARTUP_DIR = Path(os.environ['APPDATA']) / 'Microsoft' / 'Windows' / 'Start Menu' / 'Programs' / 'Startup'
SHORTCUT_PATH = STARTUP_DIR / 'Desktop Hub Office.lnk'


def install():
    pythonw = ROOT / '.venv' / 'Scripts' / 'pythonw.exe'
    if not pythonw.is_file():
        raise FileNotFoundError(f'Missing {pythonw}')
    ico = ROOT / 'server' / 'hub.ico'
    ps = (
        f"$sh = New-Object -ComObject WScript.Shell; "
        f"$lnk = $sh.CreateShortcut('{SHORTCUT_PATH}'); "
        f"$lnk.TargetPath = '{pythonw}'; "
        f"$lnk.Arguments = 'tray.py'; "
        f"$lnk.WorkingDirectory = '{ROOT}'; "
        f"$lnk.Description = 'Desktop Hub Office USB Monitor'; "
        + (f"$lnk.IconLocation = '{ico}'; " if ico.is_file() else '')
        + "$lnk.Save()"
    )
    subprocess.run(['powershell', '-NoProfile', '-Command', ps], check=True)
    print(f'Installed startup shortcut: {SHORTCUT_PATH}')


def remove():
    if SHORTCUT_PATH.is_file():
        SHORTCUT_PATH.unlink()
        print(f'Removed startup shortcut: {SHORTCUT_PATH}')
    else:
        print('No startup shortcut found.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--remove', action='store_true')
    args = parser.parse_args()
    if args.remove:
        remove()
    else:
        install()
