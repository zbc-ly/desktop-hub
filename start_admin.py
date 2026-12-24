"""Request foreground privileges once, before starting the Windows service."""
import ctypes
import os
from pathlib import Path
import subprocess
import sys


def main():
    root = Path(__file__).resolve().parent
    os.chdir(root)
    shell = ctypes.windll.shell32
    if shell.IsUserAnAdmin():
        import runpy
        sys.path.insert(0, str(root))
        runpy.run_module('server.main', run_name='__main__')
        return 0
    execute = shell.ShellExecuteW
    execute.argtypes = [ctypes.c_void_p] + [ctypes.c_wchar_p]*4 + [ctypes.c_int]
    execute.restype = ctypes.c_ssize_t
    params = subprocess.list2cmdline(['-I', str(Path(__file__).resolve()), *sys.argv[1:]])
    result = execute(None, 'runas', sys.executable, params, str(root), 1)
    if result <= 32:
        print('未获得管理员权限，中控台未启动。')
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
