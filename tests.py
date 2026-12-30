import datetime
import json
import sqlite3
import subprocess
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import agent
from server import adb_guard, ai_tracker, audio_bridge, autostart, machine, main, remote, token_usage, weather


def _proc(stdout='', stderr='', returncode=0):
    return subprocess.CompletedProcess(args=['adb'], returncode=returncode, stdout=stdout, stderr=stderr)


class OfficeHubTest(unittest.TestCase):
    def setUp(self):
        self.base = 'http://127.0.0.1:8789'
        self.client = TestClient(main.app, base_url=self.base, headers={'origin': self.base})
        main._snapshot = {}
        main._sampled_at = 0.0
        main._remote_acked.clear()

    def test_home_serves_monitor_page(self):
        res = self.client.get('/')
        self.assertEqual(res.status_code, 200)
        self.assertIn('Desktop Hub', res.text)
        self.assertIn('/app.js', res.text)
        self.assertIn('no-cache', res.headers.get('cache-control', ''))

        js = self.client.get('/app.js')
        self.assertEqual(js.status_code, 200)
        self.assertIn('WebSocket', js.text)

    @patch('server.remote.fetch_remote', return_value={'online': False, 'label': '副机', 'host': '192.168.1.85', 'addr': '192.168.1.85:8790', 'error': 'offline'})
    def test_health_and_host_guard(self, _remote):
        res = self.client.get('/api/health')
        self.assertEqual(res.status_code, 200)
        payload = res.json()
        self.assertTrue(payload['ok'])
        self.assertEqual(payload['port'], main.DEFAULT_PORT)
        self.assertTrue(payload['bootTime'])
        self.assertEqual(len(payload['aiCards']), 3)

        bad_host = self.client.get('/api/health', headers={'host': '192.168.1.10:8789', 'origin': 'http://192.168.1.10:8789'})
        self.assertEqual(bad_host.status_code, 403)

    def test_origin_guard_and_ai_endpoints(self):
        bad = self.client.post('/api/ai/event', json={'app': 'antigravity', 'event': 'PreInvocation'}, headers={'origin': 'http://evil.example'})
        self.assertEqual(bad.status_code, 403)

        ok_run = self.client.post('/api/ai/event', json={'app': 'antigravity', 'event': 'PreToolUse', 'detail': 'run_command', 'step': 3})
        self.assertEqual(ok_run.status_code, 200)
        self.assertEqual(ok_run.json()['state']['status'], 'running')

        ok_stop = self.client.post('/api/ai/event', json={'app': 'antigravity', 'event': 'Stop', 'step': 3})
        self.assertEqual(ok_stop.status_code, 200)
        self.assertEqual(ok_stop.json()['state']['status'], 'done')

        ok_wait = self.client.post('/api/ai/event', json={'app': 'antigravity', 'event': 'waiting', 'detail': '等待确认方案'})
        self.assertEqual(ok_wait.status_code, 200)
        self.assertEqual(ok_wait.json()['state']['status'], 'waiting')
        self.assertEqual(ok_wait.json()['state']['activity'], 'waiting')

        ok_ack = self.client.post('/api/ai/ack', json={'node': 'local', 'app': 'antigravity'})
        self.assertEqual(ok_ack.status_code, 200)
        self.assertEqual(machine.local_ai.snapshot()['antigravity']['status'], 'idle')

        with patch('server.launcher.focus_or_launch', return_value={'ok': True, 'action': 'focused', 'message': '已切到 Antigravity'}) as mock_focus:
            res_focus = self.client.post('/api/ai/focus', json={'node': 'local', 'app': 'antigravity'})
            self.assertEqual(res_focus.status_code, 200)
            self.assertIn('Antigravity', res_focus.json()['message'])
            mock_focus.assert_called_once_with('antigravity')

        bad_app = self.client.post('/api/ai/focus', json={'node': 'local', 'app': 'calc'})
        self.assertEqual(bad_app.status_code, 400)

        with patch('server.launcher.show_desktop', return_value={'ok': True, 'message': '已切换显示桌面'}) as mock_desk:
            res_desk = self.client.post('/api/desktop', json={'node': 'local'})
            self.assertEqual(res_desk.status_code, 200)
            self.assertIn('显示桌面', res_desk.json()['message'])
            mock_desk.assert_called_once()

        with self.assertRaises(Exception):
            with self.client.websocket_connect('ws://127.0.0.1:8789/ws', headers={'origin': 'http://evil.example'}) as ws:
                ws.receive_json()

    @patch('server.remote.fetch_remote', return_value={
        'online': True,
        'label': '副机',
        'host': 'PC-B',
        'bootTime': '09:15',
        'cpu': 22,
        'ram': {'used': 1024, 'total': 2048, 'percent': 50},
        'ai': {
            'antigravity': {'status': 'idle', 'detail': '空闲待命'},
            'codex': {'status': 'running', 'detail': '执行命令 · 第 2 步', 'progress': 35},
        },
    })
    def test_ws_streams_dual_pc_and_ai_cards(self, _remote):
        with self.client.websocket_connect('ws://127.0.0.1:8789/ws', headers={'origin': self.base}) as ws:
            data = ws.receive_json()
            for key in ('local', 'remote', 'aiCards', 'bootTime', 'adb'):
                self.assertIn(key, data)
            self.assertEqual(len(data['aiCards']), 3)
            self.assertEqual(data['aiCards'][2]['app'], 'codex')
            self.assertEqual(data['aiCards'][2]['status'], 'running')

    def test_codex_log_tracker_running_and_done(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            sess_dir = home / '.codex' / 'sessions' / '2026' / '12' / '25'
            sess_dir.mkdir(parents=True)
            log_file = sess_dir / 'rollout-1.jsonl'

            big_output = 'x' * 40000
            lines = [
                json.dumps({'type': 'event_msg', 'payload': {'type': 'task_started'}}),
                json.dumps({'type': 'response_item', 'payload': {'type': 'function_call', 'name': 'exec_command'}}),
                json.dumps({'type': 'response_item', 'payload': {'type': 'function_call_output', 'output': big_output}}),
                json.dumps({'type': 'event_msg', 'payload': {'type': 'agent_message', 'text': 'intermediate update'}}),
            ]
            log_file.write_text('\n'.join(lines) + '\n', encoding='utf-8')
            tracker = ai_tracker.AiTracker(apps=('codex',), home=home)

            # Even 120s later while Codex process is alive and no task_complete arrived, must remain running!
            with patch('server.ai_tracker._running_process_names', return_value={'codex.exe'}):
                with patch('time.time', return_value=log_file.stat().st_mtime + 120.0):
                    snap = tracker.snapshot()['codex']
                    self.assertEqual(snap['status'], 'running')
                    self.assertIn('输出回复', snap['detail'])

            # Append turn_complete -> done
            with log_file.open('a', encoding='utf-8') as f:
                f.write(json.dumps({'type': 'event_msg', 'payload': {'type': 'turn_complete'}}) + '\n')
            with patch('server.ai_tracker._running_process_names', return_value={'codex.exe'}):
                with patch('time.time', return_value=log_file.stat().st_mtime + 5.0):
                    snap2 = tracker.snapshot()['codex']
                    self.assertEqual(snap2['status'], 'done')
                    self.assertEqual(snap2['progress'], 100)

    def test_codex_large_single_line_tail_recovery(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            sess_dir = home / '.codex' / 'sessions' / '2026' / '12' / '29'
            sess_dir.mkdir(parents=True)
            log_file = sess_dir / 'rollout-big.jsonl'
            # Single line > 256 KB (e.g. screenshot payload)
            huge_line = json.dumps({'type': 'response_item', 'payload': {'type': 'function_call_output', 'output': 'A' * 350000}})
            log_file.write_text(
                json.dumps({'type': 'event_msg', 'payload': {'type': 'task_started'}}) + '\n' + huge_line + '\n',
                encoding='utf-8',
            )
            tracker = ai_tracker.AiTracker(apps=('codex',), home=home)
            with patch('server.ai_tracker._running_process_names', return_value={'codex.exe'}):
                snap = tracker.snapshot()['codex']
                self.assertEqual(snap['status'], 'running')

    def test_weather_wmo_mapping_and_api(self):
        self.assertEqual(weather.map_wmo_condition(0, 5), 'clear')
        self.assertEqual(weather.map_wmo_condition(3, 8), 'cloudy')
        self.assertEqual(weather.map_wmo_condition(45, 2), 'fog')
        self.assertEqual(weather.map_wmo_condition(61, 10), 'rain_light')
        self.assertEqual(weather.map_wmo_condition(65, 20), 'rain_heavy')
        self.assertEqual(weather.map_wmo_condition(95, 25), 'thunder')
        self.assertEqual(weather.map_wmo_condition(73, 12), 'snow')
        self.assertEqual(weather.map_wmo_condition(0, 38), 'wind')

        sample_w = {
            'ok': True, 'city': '北京', 'condition': 'clear', 'conditionLabel': '晴朗',
            'temp': 4.5, 'feelsLike': 2.0, 'humidity': 38, 'windKmh': 11.0,
            'daily': [], 'updatedAt': 1700000000, 'source': 'open-meteo', 'error': '',
        }
        with patch('server.weather.service.get_weather', return_value=sample_w):
            res = self.client.get('/api/weather')
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()['city'], '北京')
            bad = self.client.get('/api/weather', headers={'host': '192.168.1.9:8789'})
            self.assertEqual(bad.status_code, 403)

    def test_machine_sample_fields(self):
        snap = machine.sample()
        self.assertTrue(snap['online'])
        self.assertTrue(snap['bootTime'])
        self.assertIn('antigravity', snap['ai'])
        self.assertIn('tokens', snap)
        self.assertIn('today', snap['tokens'])
        self.assertIn('week', snap['tokens'])
        self.assertIsInstance(snap['cpu'], int)
        self.assertIn('percent', snap['ram'])

    def test_cc_switch_token_usage_query_and_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / 'cc-switch.db'
            con = sqlite3.connect(db)
            con.execute(
                '''
                CREATE TABLE proxy_request_logs (
                    request_id TEXT PRIMARY KEY,
                    input_tokens INTEGER NOT NULL DEFAULT 0,
                    output_tokens INTEGER NOT NULL DEFAULT 0,
                    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
                    cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
                    input_token_semantics INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL
                )
                '''
            )
            con.execute(
                '''
                CREATE TABLE usage_daily_rollups (
                    date TEXT NOT NULL,
                    input_tokens INTEGER NOT NULL DEFAULT 0,
                    output_tokens INTEGER NOT NULL DEFAULT 0,
                    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
                    cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
                    input_token_semantics INTEGER NOT NULL DEFAULT 2
                )
                '''
            )
            # Friday 2026-12-25 15:00 local time; Monday is 2026-12-21
            now = datetime.datetime(2026, 12, 25, 15, 0, 0)
            today_ts = int(datetime.datetime(2026, 12, 25, 10, 0, 0).timestamp())
            wed_ts = int(datetime.datetime(2026, 12, 23, 10, 0, 0).timestamp())
            prev_week_ts = int(datetime.datetime(2026, 12, 20, 23, 0, 0).timestamp())

            # semantics=2 (fresh input): total = 1000 + 200 + 5000 + 100 = 6300
            con.execute(
                'INSERT INTO proxy_request_logs VALUES (?, ?, ?, ?, ?, ?, ?)',
                ('r1', 1000, 200, 5000, 100, 2, today_ts),
            )
            # semantics=1 (total-inclusive): total = max(4000, 3000+500) + 300 = 4300
            con.execute(
                'INSERT INTO proxy_request_logs VALUES (?, ?, ?, ?, ?, ?, ?)',
                ('r2', 4000, 300, 3000, 500, 1, today_ts),
            )
            # Wednesday semantics=0 (cache_read inclusive): total = max(2000, 1500) + 100 + 400 = 2500
            con.execute(
                'INSERT INTO proxy_request_logs VALUES (?, ?, ?, ?, ?, ?, ?)',
                ('r3', 2000, 400, 1500, 100, 0, wed_ts),
            )
            # Previous Sunday: excluded from this week
            con.execute(
                'INSERT INTO proxy_request_logs VALUES (?, ?, ?, ?, ?, ?, ?)',
                ('r4', 99999, 99999, 0, 0, 2, prev_week_ts),
            )
            # Rollup for Tuesday (not in proxy_request_logs): adds 10000 to week
            con.execute(
                'INSERT INTO usage_daily_rollups VALUES (?, ?, ?, ?, ?, ?)',
                ('2026-12-22', 8000, 2000, 0, 0, 2),
            )
            # Rollup for Wednesday (already covered by proxy_request_logs): must NOT double count
            con.execute(
                'INSERT INTO usage_daily_rollups VALUES (?, ?, ?, ?, ?, ?)',
                ('2026-12-23', 50000, 0, 0, 0, 2),
            )
            con.commit()
            con.close()

            res = token_usage.query_cc_switch(db, now=now)
            self.assertTrue(res['available'])
            self.assertEqual(res['today'], 6300 + 4300)
            self.assertEqual(res['week'], 6300 + 4300 + 2500 + 10000)

            reader = token_usage.TokenUsageReader(db_path=db, ttl=600.0)
            with patch('server.token_usage.query_cc_switch', wraps=token_usage.query_cc_switch) as spy:
                s1 = reader.snapshot()
                s2 = reader.snapshot()
                self.assertEqual(spy.call_count, 1)
                self.assertEqual(s1['today'], s2['today'])

    def test_autostart_registry_roundtrip(self):
        key_name = 'DesktopHubUnitTestEntry'
        try:
            autostart.set_enabled(key_name, '', False)
            self.assertFalse(autostart.is_enabled(key_name))
            autostart.set_enabled(key_name, '"C:\\temp\\hub-agent.exe"', True)
            self.assertTrue(autostart.is_enabled(key_name))
            self.assertEqual(autostart.get_command(key_name), '"C:\\temp\\hub-agent.exe"')
            autostart.sync_path_if_enabled(key_name, '"D:\\tools\\hub-agent.exe"')
            self.assertEqual(autostart.get_command(key_name), '"D:\\tools\\hub-agent.exe"')
            autostart.set_enabled(key_name, '', False)
            self.assertFalse(autostart.is_enabled(key_name))
        finally:
            autostart.set_enabled(key_name, '', False)

    def test_audio_bridge_status_and_channel_norm(self):
        res = self.client.get('/api/audio/status')
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body['ok'])
        self.assertIn('supported', body)
        self.assertIn('rate', body)

        bad = self.client.get('/api/audio/status', headers={'host': '192.168.1.10:8789'})
        self.assertEqual(bad.status_code, 403)

        # Mono int16 [100, -200] -> Stereo int16 [100, 100, -200, -200]
        import array
        mono = array.array('h', [100, -200]).tobytes()
        stereo = array.array('h')
        stereo.frombytes(audio_bridge._to_stereo_int16(mono, 1))
        self.assertEqual(list(stereo), [100, 100, -200, -200])

        # 4-ch surround -> front L/R pair
        quad = array.array('h', [10, 20, 30, 40, 50, 60, 70, 80]).tobytes()
        down = array.array('h')
        down.frombytes(audio_bridge._to_stereo_int16(quad, 4))
        self.assertEqual(list(down), [10, 20, 50, 60])

    def test_agent_and_remote_fetch(self):
        srv = ThreadingHTTPServer(('127.0.0.1', 0), agent.make_handler(token='secret-123', allowed_ip='127.0.0.1'))
        port = srv.server_address[1]
        thread = threading.Thread(target=srv.serve_forever, daemon=True)
        thread.start()
        try:
            bad = remote.fetch_remote({'name': '副机', 'host': '127.0.0.1', 'port': port, 'token': 'wrong', 'timeout': 1.0})
            self.assertFalse(bad['online'])
            self.assertIn('Token', bad['error'])

            ok = remote.fetch_remote({'name': '副机', 'host': '127.0.0.1', 'port': port, 'token': 'secret-123', 'timeout': 1.0})
            self.assertTrue(ok['online'])
            self.assertIn('bootTime', ok)
            self.assertIn('antigravity', ok['ai'])
            self.assertIn('codex', ok['ai'])
        finally:
            srv.shutdown()
            srv.server_close()

    def test_adb_parse_and_pick(self):
        raw = 'List of devices attached\nabc123\tunauthorized\nredmi9a\tdevice\n'
        devices = adb_guard.parse_devices(raw)
        self.assertEqual(adb_guard.pick_device(devices), ('redmi9a', 'device'))

    @patch('server.adb_guard.find_adb', return_value='C:\\tools\\adb.exe')
    def test_adb_guard_connect_and_restore(self, _find):
        guard = adb_guard.AdbGuard(port=8789, verify_every=10.0, preferred_serial='', browser_package='mark.via')
        calls = []

        def fake_run(_adb_bin, args, timeout=10.0):
            calls.append(args)
            if args == ['devices']:
                return _proc(stdout='List of devices attached\n9a01\tdevice\n')
            if args[-2:] == ['reverse', '--list']:
                return _proc(stdout='')
            return _proc(stdout='')

        guard._run = fake_run
        state = guard.sync_once()
        self.assertEqual(state['status'], 'connected')
        self.assertTrue(state['reversed'])

        calls.clear()
        self.assertTrue(guard.sleep_phone())
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][:3], ['-s', '9a01', 'shell'])
        self.assertIn('input keyevent 223', calls[0][3])
        self.assertIn('am force-stop local.desktophub.office', calls[0][3])

        # While PC is locked/sleeping, background sync_once must NOT re-wake the phone
        calls.clear()
        guard.sync_once()
        self.assertFalse(any('KEYCODE_WAKEUP' in a for a in calls))

        # Unlock/resume reconnect clears sleeping state and wakes phone
        calls.clear()
        guard.reconnect(open_browser=True)
        self.assertTrue(any('KEYCODE_WAKEUP' in a for a in calls))


if __name__ == '__main__':
    unittest.main()
