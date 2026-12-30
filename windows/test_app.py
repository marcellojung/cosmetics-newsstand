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

    def test_tray_clock_without_browser(self):
        # A sleeping PC can cross the daily cutoff between hourly checks.
        stand = self.host.stand
        six = datetime(2026, 12, 30, 6, 0, tzinfo=app.collector.KST)
        stand.last_check = six - app.timedelta(minutes=3)
        with patch.object(app, 'datetime') as clock, patch.object(stand, 'refresh') as refresh:
            clock.now.return_value = six - app.timedelta(seconds=1)
            app.DesktopHost.service_actions(self.host)
            refresh.assert_not_called()
            clock.now.return_value = six
            app.DesktopHost.service_actions(self.host)
            refresh.assert_called_once_with('ready')
            refresh.reset_mock()
            stand.last_check = six
            clock.now.return_value = six + app.timedelta(hours=1)
            app.DesktopHost.service_actions(self.host)
            refresh.assert_called_once_with('ready')

    def test_desktop_lifetime(self):
        from threading import Event
        import os
        with patch.object(app, 'scheduled', return_value=False), \
                app.DesktopHost(self.root) as host, patch.object(app, 'open_window') as opened, \
                patch.object(host.stand, 'refresh') as refresh:
            ready = Event()
            refreshed = Event()
            opened.side_effect = lambda url: ready.set()
            refresh.side_effect = lambda command: refreshed.set()
            reader, writer = os.pipe()
            with os.fdopen(reader, 'rb') as commands:
                with os.fdopen(writer, 'wb', buffering=0) as sender:
                    desktop = Thread(target=app.serve_desktop, args=(host,commands), daemon=True)
                    desktop.start()
                    self.assertTrue(refreshed.wait(4))
                    opened.assert_not_called()
                    for _ in range(2):
                        ready.clear()
                        sender.write(b'ignored\nopen\n')
                        self.assertTrue(ready.wait(4))
                        self.assertEqual(opened.call_args.args, (host.url,))
                    self.assertEqual(opened.call_count, 2)
                    with urlopen(host.url+'host.js', timeout=3) as script:
                        self.assertIn(b'tray: true', script.read())
                    self.assertTrue(desktop.is_alive())
                desktop.join(timeout=4)
                self.assertFalse(desktop.is_alive())

    def test_uninstall_only_own_scheduler(self):
        from xml.etree import ElementTree as ET
        from subprocess import CompletedProcess
        exe = Path(sys.executable).with_name('pythonw.exe')
        for binary, script, should_delete in [
                (exe, app.HERE/'app.py', True),
                (exe, self.root/'other.py', False),
                (self.root/'pythonw.exe', app.HERE/'app.py', False)]:
            node = ET.fromstring('<Task xmlns="urn:test"><Exec/></Task>')
            ET.SubElement(node[0], 'Command').text = str(binary)
            ET.SubElement(node[0], 'Arguments').text = f'-B "{script}" --collect'
            result = CompletedProcess([], 0, ET.tostring(node, encoding='utf-16'))
            with patch.object(app,'task_result',return_value=result), patch.object(app,'task') as task:
                app.remove_installed_task()
                if should_delete:
                    task.assert_called_once_with('/Delete','/F')
                else:
                    task.assert_not_called()

    def test_start_browser(self):
        with patch.object(app, 'open_window') as start, patch.object(app,'scheduled',return_value=False), \
                patch.object(app.collector,'ROOT', self.root), patch.object(app.Host,'handle_request',
                lambda host: setattr(host.stand,'active',-1000)):
            app.main()
        self.assertRegex(start.call_args.args[0], r'^http://127\.0\.0\.1:\d+/.+/$')


if __name__ == '__main__':
    unittest.main()
