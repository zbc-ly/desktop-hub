"""ADB reverse tunnel and USB reconnect guard for the wired phone console."""
import logging
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path

log = logging.getLogger('desktop_hub.adb')
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


def find_adb(root=None):
    """Locate adb.exe from HUB_ADB, local platform-tools, or system PATH."""
    env_path = os.environ.get('HUB_ADB', '').strip()
    if env_path and Path(env_path).is_file():
        return env_path
    if root is not None:
        root = Path(root)
        for rel in ('platform-tools/adb.exe', 'adb/adb.exe', 'adb.exe'):
            candidate = root / rel
            if candidate.is_file():
                return str(candidate)
    return shutil.which('adb')


def parse_devices(output):
    """Parse `adb devices` stdout into a list of (serial, state) tuples."""
    devices = []
    for raw in (output or '').splitlines():
        line = raw.strip()
        if not line or line.startswith('List of devices') or line.startswith('*'):
            continue
        parts = line.split()
        if len(parts) >= 2:
            devices.append((parts[0], parts[1]))
    return devices


def pick_device(devices, preferred_serial=''):
    """Select the target device, preferring an online `device` state."""
    if preferred_serial:
        for serial, state in devices:
            if serial == preferred_serial:
                return serial, state
        return None, None
    for serial, state in devices:
        if state == 'device':
            return serial, state
    return devices[0] if devices else (None, None)


class AdbGuard:
    """Monitors USB ADB connectivity, maintains `adb reverse`, and wakes phone."""

    def __init__(self, port=8789, root=None, interval=3.0, verify_every=15.0,
                 preferred_serial=None, browser_package=None, auto_open=True):
        self.port = int(port)
        self.root = Path(root) if root else Path(__file__).resolve().parents[1]
        self.interval = float(interval)
        self.verify_every = float(verify_every)
        self.preferred_serial = (
            os.environ.get('HUB_ADB_SERIAL', '').strip()
            if preferred_serial is None else preferred_serial
        )
        self.browser_package = (
            os.environ.get('HUB_ANDROID_PACKAGE', '').strip()
            if browser_package is None else browser_package
        )
        self.auto_open = bool(auto_open)

        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = None
        self._last_verify = 0.0
        self._sleeping = False
        self._state = {
            'status': 'disconnected',
            'serial': '',
            'reversed': False,
            'adbPath': '',
            'lastSync': 0,
            'error': '',
        }

    def snapshot(self):
        with self._lock:
            return dict(self._state)

    def _run(self, adb_bin, args, timeout=10.0):
        cmd = [adb_bin, *args]
        return subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='replace',
            timeout=timeout,
            creationflags=NO_WINDOW,
        )

    def _setup_tunnel(self, adb_bin, serial, open_browser):
        target = f'tcp:{self.port}'
        res = self._run(adb_bin, ['-s', serial, 'reverse', target, target])
        if res.returncode != 0:
            err = (res.stderr or res.stdout or 'adb reverse 失败').strip()
            return False, err

        if open_browser:
            url = f'http://127.0.0.1:{self.port}/'
            self._run(adb_bin, ['-s', serial, 'shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'])
            if not self.browser_package:
                app_res = self._run(adb_bin, ['-s', serial, 'shell', 'am', 'start', '-n', 'local.desktophub.office/.Hub'])
                if app_res.returncode == 0 and 'Error' not in (app_res.stdout + app_res.stderr):
                    return True, ''
            open_args = ['-s', serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url]
            if self.browser_package:
                open_args.extend(['-p', self.browser_package])
            self._run(adb_bin, open_args)
        return True, ''

    def _has_reverse(self, adb_bin, serial):
        res = self._run(adb_bin, ['-s', serial, 'reverse', '--list'])
        if res.returncode != 0:
            return False
        token = f'tcp:{self.port}'
        return any(token in line for line in res.stdout.splitlines())

    def sync_once(self, force_open=False):
        """Run one check cycle. Thread-safe and testable without background loop."""
        with self._lock:
            adb_bin = find_adb(self.root)
            if not adb_bin:
                self._state.update(
                    status='missing',
                    serial='',
                    reversed=False,
                    adbPath='',
                    error='未找到 adb.exe，请安装 platform-tools 或配置 HUB_ADB',
                )
                return dict(self._state)

            self._state['adbPath'] = adb_bin
            try:
                res = self._run(adb_bin, ['devices'])
            except (OSError, subprocess.SubprocessError) as exc:
                self._state.update(status='disconnected', serial='', reversed=False, error=str(exc))
                return dict(self._state)

            if res.returncode != 0:
                err = (res.stderr or res.stdout or 'adb devices 失败').strip()
                self._state.update(status='disconnected', serial='', reversed=False, error=err)
                return dict(self._state)

            serial, dev_state = pick_device(parse_devices(res.stdout), self.preferred_serial)
            if not serial:
                if self._state['status'] == 'connected':
                    log.info('USB device disconnected')
                self._state.update(status='disconnected', serial='', reversed=False, error='')
                return dict(self._state)

            if dev_state != 'device':
                msg = '请在手机上点击“允许 USB 调试”' if dev_state == 'unauthorized' else f'设备状态异常: {dev_state}'
                self._state.update(status=dev_state, serial=serial, reversed=False, error=msg)
                return dict(self._state)

            was_connected = (
                self._state['status'] == 'connected'
                and self._state['serial'] == serial
                and self._state['reversed']
            )
            now = time.monotonic()

            try:
                if self._sleeping and not force_open:
                    # PC is locked/sleeping/shutting down: keep tunnel check quiet and never wake phone
                    return dict(self._state)

                if not was_connected or force_open:
                    self._sleeping = False
                    ok, err = self._setup_tunnel(adb_bin, serial, open_browser=force_open or self.auto_open)
                    if ok:
                        log.info('ADB reverse ready on %s -> 127.0.0.1:%d', serial, self.port)
                        self._last_verify = now
                        self._state.update(
                            status='connected',
                            serial=serial,
                            reversed=True,
                            lastSync=int(time.time()),
                            error='',
                        )
                    else:
                        log.warning('ADB reverse failed on %s: %s', serial, err)
                        self._state.update(status='error', serial=serial, reversed=False, error=err)
                elif now - self._last_verify >= self.verify_every:
                    self._last_verify = now
                    if not self._has_reverse(adb_bin, serial):
                        ok, err = self._setup_tunnel(adb_bin, serial, open_browser=False)
                        if ok:
                            log.info('ADB reverse restored on %s', serial)
                            self._state.update(reversed=True, lastSync=int(time.time()), error='')
                        else:
                            self._state.update(status='error', reversed=False, error=err)
            except (OSError, subprocess.SubprocessError) as exc:
                self._state.update(status='error', serial=serial, reversed=False, error=str(exc))

            return dict(self._state)

    def reconnect(self, open_browser=True):
        """Force re-establishing reverse tunnel and optionally opening the page."""
        with self._lock:
            self._sleeping = False
        return self.sync_once(force_open=open_browser)

    def sleep_phone(self):
        """Put the phone screen to sleep and stop the fullscreen app via fast detached ADB shell.

        Dispatches `input keyevent 223; am force-stop ...` detached inside Android (~55ms)
        so Windows shutdown/suspend cannot abort the sleep command before it completes.
        """
        with self._lock:
            self._sleeping = True
            adb_bin = self._state.get('adbPath') or find_adb(self.root)
            if not adb_bin:
                return False
            serial = self._state.get('serial')
            if not serial:
                try:
                    res = self._run(adb_bin, ['devices'], timeout=1.5)
                    serial, state = pick_device(parse_devices(res.stdout), self.preferred_serial)
                    if state != 'device':
                        serial = None
                except Exception:
                    serial = None
            if not serial:
                return False
            try:
                cmd = "nohup sh -c 'input keyevent 223; am force-stop local.desktophub.office' >/dev/null 2>&1 &"
                self._run(adb_bin, ['-s', serial, 'shell', cmd], timeout=2.5)
                log.info('Put phone %s to sleep (detached fast dispatch)', serial)
                return True
            except Exception as exc:
                log.warning('Failed to sleep phone %s: %s', serial, exc)
                return False

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name='adb-guard', daemon=True)
        self._thread.start()

    def _loop(self):
        while not self._stop.is_set():
            try:
                self.sync_once()
            except Exception:
                log.exception('ADB guard loop error')
            self._stop.wait(self.interval)

    def stop(self):
        self._stop.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)
