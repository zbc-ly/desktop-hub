"""Install or remove the non-blocking Antigravity lifecycle hook in ~/.gemini/config/hooks.json."""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOOK_NAME = 'desktop-hub-monitor'


def build_command(port=8789):
    python_exe = ROOT / '.venv' / 'Scripts' / 'pythonw.exe'
    if not python_exe.is_file():
        python_exe = Path(sys.executable)
    script = ROOT / 'scripts' / 'agy_hook.py'
    if port != 8789:
        return f'set HUB_AI_PORT={port} && "{python_exe}" "{script}"'
    return f'"{python_exe}" "{script}"'


def install(port=8789):
    cfg_dir = Path.home() / '.gemini' / 'config'
    cfg_dir.mkdir(parents=True, exist_ok=True)
    path = cfg_dir / 'hooks.json'
    data = {}
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding='utf-8-sig'))
        except Exception:
            data = {}
    cmd = build_command(port)
    handler = {'type': 'command', 'command': cmd, 'timeout': 3}
    data[HOOK_NAME] = {
        'enabled': True,
        'PreInvocation': [handler],
        'PreToolUse': [{'matcher': '*', 'hooks': [handler]}],
        'PostToolUse': [{'matcher': '*', 'hooks': [handler]}],
        'Stop': [handler],
    }
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Installed {HOOK_NAME} in {path}')


def uninstall():
    path = Path.home() / '.gemini' / 'config' / 'hooks.json'
    if not path.is_file():
        return
    try:
        data = json.loads(path.read_text(encoding='utf-8-sig'))
    except Exception:
        return
    if HOOK_NAME in data:
        del data[HOOK_NAME]
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(f'Removed {HOOK_NAME} from {path}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8789)
    parser.add_argument('--remove', action='store_true')
    args = parser.parse_args()
    if args.remove:
        uninstall()
    else:
        install(args.port)
