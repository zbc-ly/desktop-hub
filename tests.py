import unittest
import tempfile
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch,Mock
from server import wegame
from fastapi.testclient import TestClient
from server import main

class HubTest(unittest.TestCase):
    def test_button_requires_logo_and_enabled_fill(self):
        import numpy as np
        frame=np.zeros((686,1220,3),dtype=np.uint8)
        self.assertIsNone(wegame.detect(frame))
        frame[627:667,953:1153]=[255,185,64]
        self.assertIsNone(wegame.detect(frame))
        frame[636:659,1023:1084]=wegame.MARKS['start'][:,:,None]
        self.assertIsNone(wegame.detect(frame))
        frame[77:104,38:69]=wegame.MARKS['logo'][:,:,None]
        self.assertEqual(wegame.detect(frame),(1053,647))
        frame[627:667,953:1153]=[180,180,180]
        frame[636:659,1023:1084]=wegame.MARKS['start'][:,:,None]
        self.assertIsNone(wegame.detect(frame))

    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(main,'database',main.Path(tmp.name)/'test.db'))
        self.c = TestClient(main.app,base_url='http://localhost',headers={'origin':'http://localhost'})
        main.cooldowns.clear()

    def test_apk(self):
        download=self.c.get('/desktop-hub.apk')
        self.assertEqual(download.headers['content-type'],'application/vnd.android.package-archive')
        self.assertTrue(download.content.startswith(b'PK'))

    def test_revoke(self):
        self.pair()
        self.assertTrue(main.paired(self.c))
        main.revoke()
        self.assertFalse(main.paired(self.c))

    @patch('server.main.addresses',return_value={'192.168.31.16'})
    def test_tablet_stream(self,addresses):
        base='http://192.168.31.16:8788'
        with TestClient(main.app,base_url=base,headers={'origin':base}) as c:
            self.assertEqual(c.post('/api/pair',json={'key':main.pin}).status_code,200)
            with c.websocket_connect('ws://192.168.31.16:8788/ws',headers={'origin':base}) as ws:
                data=ws.receive_json()
                self.assertIn('cpu',data)
                self.assertIn('media',data)
                self.assertIn('volume',data)
                main.revoke()
                self.assertEqual(ws.receive()['code'],4401)

    def test_timeline(self):
        line=SimpleNamespace(position=timedelta(seconds=10),end_time=timedelta(seconds=30),
                            last_updated_time=datetime.fromtimestamp(1700000000,timezone.utc))
        info=SimpleNamespace(title='test',artist='artist')
        playback=SimpleNamespace(playback_rate=1,playback_status=SimpleNamespace(value=4))
        with patch('time.time',return_value=1700000005):
            self.assertEqual(main.machine.timeline(info,line,playback)['position'],15)
            playback.playback_status.value=5
            self.assertEqual(main.machine.timeline(info,line,playback)['position'],10)

    @patch('server.machine.ctypes.windll.user32.keybd_event')
    def test_media_keys(self,key):
        self.pair()
        for action,code in [('play',179),('prev',177),('next',176)]:
            self.assertEqual(self.c.post('/api/'+action,json={}).status_code,200)
            self.assertEqual([c.args for c in key.call_args_list],[(code,0,0,0),(code,0,2,0)])
            key.reset_mock()

    def pair(self):
        self.assertEqual(self.c.post('/api/pair',json={'key':main.pin}).status_code,200)

    def test_home(self):
        self.assertIn('Desktop Hub',self.c.get('/').text)
        self.assertEqual(self.c.get('/apps.json').status_code,404)

    def test_pair(self):
        old = main.pin
        self.assertEqual(self.c.post('/api/play',json={}).status_code,403)
        with self.c.websocket_connect('ws://localhost/ws',headers={'origin':'http://localhost'}) as s:
            self.assertEqual(s.receive()['code'],4401)
        self.pair()
        self.assertEqual(self.c.post('/api/pair',json={'key':old}).status_code,403)
        self.assertEqual(self.c.post('/api/mute',json={},headers={'origin':'http://example.org'}).status_code,403)

    @patch('server.machine.launch')
    def test_launch(self,launch):
        self.pair()
        self.assertEqual(self.c.post('/api/launch',json={'key':'../arbitrary'}).status_code,404)
        for expected in (200,429):
            self.assertEqual(self.c.post('/api/launch',json={'key':'Steam'}).status_code,expected)
        launch.assert_called_once_with('Steam')

    @patch('server.machine.control')
    def test_control(self,control):
        self.pair()
        for name in ('sleep','lock'):
            self.assertEqual(self.c.post('/api/'+name,json={}).status_code,409)
        self.assertEqual(self.c.post('/api/volume',json={'value':101}).status_code,422)
        control.assert_not_called()
        self.assertEqual(self.c.post('/api/volume',json={'value':25}).status_code,200)
        control.assert_called_once_with('volume',25)

    @patch('server.wegame.run',return_value='ok')
    @patch('server.machine.launch')
    def test_delta(self,launch,run):
        self.pair()
        res=self.c.post('/api/launch',json={'key':'delta'})
        self.assertEqual(res.status_code,200)
        run.assert_called_once()
        run.call_args.args[1]()
        launch.assert_called_once_with('delta')

    @patch('server.wegame.time.sleep')
    @patch('server.wegame.Window')
    @patch('server.wegame.find_window')
    def test_paths(self,find,window,sleep):
        state=((0,0,1600,900),(1380,850))
        for initial in (None,123):
            find.side_effect=[initial,123]
            window.reset_mock()
            win=window.return_value
            win.inspect.return_value=state
            shortcut=Mock()
            wegame.launch('root',shortcut)
            self.assertEqual(shortcut.call_count,int(initial is None))
            self.assertEqual(win.raise_once.call_count,int(initial is not None))
            win.click.assert_called_once_with(state)

    @patch('server.wegame.time.sleep')
    @patch('server.wegame.Window')
    @patch('server.wegame.find_window',return_value=123)
    def test_diagnose_no_click(self,find,window,sleep):
        wegame.launch('root',Mock(),True)
        window.return_value.click.assert_not_called()

if __name__=='__main__':
    unittest.main()
