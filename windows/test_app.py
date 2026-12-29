"""Offline tests. Run in source or against an unpacked Windows distribution."""
from datetime import datetime
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import sys

# The embedded Windows runtime uses an isolated module search path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
import app


class HostTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        with patch.object(app, 'scheduled', return_value=False):
            self.host = app.Host(self.root)
        self.addCleanup(self.host.server_close)
        self.host.stand.last_check = datetime.now(app.collector.KST)
        self.url = self.host.url
        self.origin = 'http://' + self.host.host
        Thread(target=self.host.serve_forever, args=(0.02,), daemon=True).start()
        self.addCleanup(self.host.shutdown)

    def post(self, action, origin=None, **data):
        req = Request(self.url+'api', json.dumps(dict(action=action, **data)).encode(),
                      {'Origin':origin or self.origin, 'Content-Type':'application/json'})
        with urlopen(req, timeout=5) as response:
            return json.load(response)

    def test_session(self):
        with urlopen(self.url, timeout=3) as r:
            source = r.read().decode()
            self.assertIn("connect-src 'self'", source)
            self.assertLess(source.index('host.js'), source.index('ui.js'))
        for name in ['host.js', 'monitor.js', 'ui.js', 'style.css', 'skincare.png']:
            with urlopen(self.url+name, timeout=3) as r:
                self.assertTrue(r.read())
        for url in (self.origin+'/', self.url+'../app.py', self.url+'archive.json'):
            with self.assertRaises(HTTPError) as err:
                urlopen(url, timeout=3)
            err.exception.close()
        with self.assertRaises(HTTPError) as err:
            self.post('schedule',origin='https://example.org')
        err.exception.close()
        self.assertEqual(err.exception.code,403)

    def test_preferences_and_details(self):
        self.post('write',key='watchlist',value=[{'word':'테스트'}])
        self.post('write',key='light',value=True)
        self.assertEqual(app.read_json(self.root/'preferences.json',{})['watchlist'][0]['word'],'테스트')
        with self.assertRaises(HTTPError) as err:
            self.post('write',key='archive',value=[])
        err.exception.close()
        first = self.post('state')
        self.assertEqual(self.post('state',key=first['key']),{})
        record = dict(id='123',missing='sample',details=[dict(violation='위반 내용',law='근거')])
        app.collector.save(self.root/'archive.json',dict(sanctions=dict(records={'123':record})))
        self.assertEqual(self.post('detail',id='123')['violation'],'위반 내용')
        self.assertTrue(self.post('state',key=first['key'])['db']['sanctions'])
        with self.assertRaises(HTTPError) as err:
            self.post('detail',id='123&other=1')
        err.exception.close()

    def test_actions(self):
        with patch.object(self.host.stand,'refresh') as refresh:
            for command in ('monitor','refresh'):
                self.post(command)
                refresh.assert_called_with(command)
        with patch.object(app,'toggle',return_value=True):
            self.assertTrue(self.post('schedule')['scheduled'])

    def test_exclusive_lock(self):
        path = self.root/'lock'
        with path.open('a') as a, path.open('a') as b:
            app.collector.lock_file(a)
            with self.assertRaises(BlockingIOError):
                app.collector.lock_file(b,blocking=False)
        with path.open('a') as c:
            app.collector.lock_file(c,blocking=False)

    def test_start_browser(self):
        with patch.object(app, 'open_window') as start, patch.object(app,'scheduled',return_value=False), \
                patch.object(app.collector,'ROOT', self.root), patch.object(app.Host,'handle_request',
                lambda host: setattr(host.stand,'active',-1000)):
            app.main()
        self.assertRegex(start.call_args.args[0], r'^http://127\.0\.0\.1:\d+/.+/$')


if __name__ == '__main__':
    unittest.main()
