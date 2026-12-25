import subprocess
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from server import adb_guard, machine, main


def _proc(stdout='', stderr='', returncode=0):
    return subprocess.CompletedProcess(args=['adb'], returncode=returncode, stdout=stdout, stderr=stderr)


class OfficeHubTest(unittest.TestCase):
    def setUp(self):
        self.base = 'http://127.0.0.1:8789'
        self.client = TestClient(main.app, base_url=self.base, headers={'origin': self.base})
        main._snapshot = {}
        main._sampled_at = 0.0

    def test_home_serves_monitor_page(self):
        res = self.client.get('/')
        self.assertEqual(res.status_code, 200)
        self.assertIn('Desktop Hub', res.text)
        self.assertIn('/app.js', res.text)
        self.assertIn('no-cache', res.headers.get('cache-control', ''))

        js = self.client.get('/app.js')
        self.assertEqual(js.status_code, 200)
        self.assertIn('WebSocket', js.text)

    def test_health_and_host_guard(self):
        res = self.client.get('/api/health')
        self.assertEqual(res.status_code, 200)
        payload = res.json()
        self.assertTrue(payload['ok'])
        self.assertEqual(payload['port'], main.DEFAULT_PORT)
        self.assertIn('adb', payload)

        bad_host = self.client.get('/api/health', headers={'host': '192.168.1.10:8789', 'origin': 'http://192.168.1.10:8789'})
        self.assertEqual(bad_host.status_code, 403)

    def test_origin_guard_on_post_and_ws(self):
        bad = self.client.post('/api/adb/open', headers={'origin': 'http://evil.example'})
        self.assertEqual(bad.status_code, 403)

        no_origin = TestClient(main.app, base_url=self.base).post('/api/adb/open')
        self.assertEqual(no_origin.status_code, 403)

        with patch.object(main.guard, 'reconnect', return_value={'status': 'connected', 'reversed': True}):
            ok = self.client.post('/api/adb/open')
            self.assertEqual(ok.status_code, 200)
            self.assertTrue(ok.json()['ok'])

        with self.assertRaises(Exception):
            with self.client.websocket_connect('ws://127.0.0.1:8789/ws', headers={'origin': 'http://evil.example'}) as ws:
                ws.receive_json()

    def test_ws_streams_resource_metrics(self):
        with self.client.websocket_connect('ws://127.0.0.1:8789/ws', headers={'origin': self.base}) as ws:
            data = ws.receive_json()
            for key in ('host', 'cpu', 'ram', 'diskRead', 'diskWrite', 'netDown', 'netUp', 'uptime', 'adb'):
                self.assertIn(key, data)
            self.assertGreaterEqual(data['cpu'], 0)
            self.assertGreater(data['ram']['total'], 0)

    def test_machine_sample_fields(self):
        snap = machine.sample()
        self.assertIsInstance(snap['cpu'], int)
        self.assertIn('percent', snap['ram'])
        self.assertGreaterEqual(snap['netDown'], 0)
        self.assertGreaterEqual(snap['diskRead'], 0)

    def test_adb_parse_and_pick(self):
        raw = (
            'List of devices attached\n'
            '* daemon started successfully\n'
            'abc123\tunauthorized\n'
            'redmi9a\tdevice\n'
        )
        devices = adb_guard.parse_devices(raw)
        self.assertEqual(devices, [('abc123', 'unauthorized'), ('redmi9a', 'device')])
        self.assertEqual(adb_guard.pick_device(devices), ('redmi9a', 'device'))
        self.assertEqual(adb_guard.pick_device(devices, 'abc123'), ('abc123', 'unauthorized'))
        self.assertEqual(adb_guard.pick_device(devices, 'missing'), (None, None))

    @patch('server.adb_guard.find_adb', return_value='C:\\tools\\adb.exe')
    def test_adb_guard_connect_reconnect_and_restore(self, _find):
        guard = adb_guard.AdbGuard(port=8789, verify_every=10.0, preferred_serial='', browser_package='mark.via')
        calls = []

        def fake_run(_adb_bin, args, timeout=4.0):
            calls.append(args)
            if args == ['devices']:
                return _proc(stdout=device_output[0])
            if args[-2:] == ['reverse', '--list']:
                return _proc(stdout=reverse_list[0])
            return _proc(stdout='')

        guard._run = fake_run

        # 1. Unauthorized device
        device_output = ['List of devices attached\n9a01\tunauthorized\n']
        reverse_list = ['']
        state = guard.sync_once()
        self.assertEqual(state['status'], 'unauthorized')
        self.assertFalse(state['reversed'])

        # 2. Online transition -> reverse + wakeup + open browser
        calls.clear()
        device_output[0] = 'List of devices attached\n9a01\tdevice\n'
        state = guard.sync_once()
        self.assertEqual(state['status'], 'connected')
        self.assertTrue(state['reversed'])
        self.assertIn(['-s', '9a01', 'reverse', 'tcp:8789', 'tcp:8789'], calls)
        self.assertIn(['-s', '9a01', 'shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'], calls)
        self.assertTrue(any('am' in c and '-p' in c and 'mark.via' in c for c in calls))

        # 3. Steady connected state -> no duplicate am start
        calls.clear()
        state = guard.sync_once()
        self.assertEqual(state['status'], 'connected')
        self.assertEqual(calls, [['devices']])

        # 4. Periodic verify detects dropped tunnel -> silent restore without am start
        calls.clear()
        guard._last_verify -= 20.0
        reverse_list[0] = ''
        state = guard.sync_once()
        self.assertTrue(state['reversed'])
        self.assertIn(['-s', '9a01', 'reverse', '--list'], calls)
        self.assertIn(['-s', '9a01', 'reverse', 'tcp:8789', 'tcp:8789'], calls)
        self.assertFalse(any('am' in c for c in calls))

        # 5. Cable unplugged then plugged back in -> re-establishes and wakes phone
        device_output[0] = 'List of devices attached\n'
        state = guard.sync_once()
        self.assertEqual(state['status'], 'disconnected')

        calls.clear()
        device_output[0] = 'List of devices attached\n9a01\tdevice\n'
        state = guard.sync_once()
        self.assertEqual(state['status'], 'connected')
        self.assertTrue(any('am' in c for c in calls))


if __name__ == '__main__':
    unittest.main()
