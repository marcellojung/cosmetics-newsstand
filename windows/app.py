"""Windows desktop host. Serve only the bundled UI to this local session."""
import ctypes
from datetime import datetime, timedelta
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import threading
import time
import webbrowser

HERE = Path(__file__).resolve().parent
SHARED = HERE.parent / 'shared'
WEB = SHARED / 'web'
sys.path.insert(0, str(SHARED))
import collector

TYPES = {'.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png'}
ASSETS = {p.relative_to(WEB).as_posix(): p for p in WEB.rglob('*')
          if p.is_file() and p.suffix in TYPES and not p.is_symlink()}
PREF_KEYS = {'light', 'saved', 'watchlist', 'readTo'}


def task_result(*args):
    name = 'CosmeticsNewsstand-' + hashlib.sha256(str(collector.ROOT).encode()).hexdigest()[:12]
    return subprocess.run([str(Path(os.environ['SystemRoot']) / 'System32/schtasks.exe'),
                           args[0], '/TN', name, *args[1:]], capture_output=True,
                          creationflags=subprocess.CREATE_NO_WINDOW, timeout=20)


def task(*args):
    return task_result(*args).returncode == 0


def remove_installed_task():
    # A portable copy may own the task. Do not delete it on uninstall.
    import xml.etree.ElementTree as ET
    result = task_result('/Query', '/XML')
    if result.returncode:
        return
    root = ET.fromstring(result.stdout)
    exe = root.findtext('.//{*}Exec/{*}Command', '').strip('"')
    args = root.findtext('.//{*}Exec/{*}Arguments', '')
    if (Path(exe) == Path(sys.executable).with_name('pythonw.exe')
            and str(HERE / 'app.py') in args and '--collect' in args):
        if not task('/Delete', '/F'):
            raise RuntimeError('예약 작업을 해제할 수 없습니다.')


def scheduled():
    return os.name == 'nt' and task('/Query')


def toggle():
    if scheduled():
        ok = task('/Delete', '/F')
    else:
        exe = Path(sys.executable).with_name('pythonw.exe')
        command = subprocess.list2cmdline([str(exe), '-B', str(HERE / 'app.py'), '--collect'])
        # The shared collector checks 06:00 KST and skips already completed work.
        ok = task('/Create', '/SC', 'HOURLY', '/ST', '00:00', '/TR', command, '/IT', '/RL', 'LIMITED')
    if not ok:
        raise RuntimeError('작업 스케줄러 설정 실패')
    return scheduled()


def read_json(path, default):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding='utf-8'))


class Stand:
    def __init__(self, root):
        root.mkdir(parents=True, exist_ok=True)
        self.root = root
        self.archive = root / 'archive.json'
        self.prefs = root / 'preferences.json'
        self.running = threading.Lock()
        self.auto = scheduled()
        self.error = ''
        self.last_check = None
        self.active = time.monotonic()

    def refresh(self, command):
        if not self.running.acquire(blocking=False):
            return
        self.last_check = datetime.now(collector.KST)
        self.error = ''

        def work():
            try:
                collector.run(self.root, force=command == 'refresh', monitor_only=command == 'monitor')
            except Exception:
                self.error = '수집할 수 없습니다. 네트워크와 저장 폴더를 확인해 주세요.'
                return
            finally:
                self.running.release()
            collector.backfill(self.root)
        threading.Thread(target=work, daemon=True).start()

    def check(self):
        now = datetime.now(collector.KST)
        six = now.replace(hour=6, minute=0, second=0, microsecond=0)
        if (not self.last_check or now - self.last_check >= timedelta(hours=1)
                or self.last_check < six <= now):
            self.refresh('ready')

    def state(self, previous):
        self.active = time.monotonic()
        self.check()
        busy = self.running.locked()
        modified = self.archive.stat().st_mtime_ns if self.archive.exists() else 0
        key = f'{modified}-{busy}-{self.auto}-{self.error}'
        if key == previous:
            return {}
        db = read_json(self.archive, dict(items={}, editions={}, sources=collector.catalog()))
        return dict(key=key, db=db, busy=busy, scheduled=self.auto, error=self.error)

    def store(self, name, value):
        if name not in PREF_KEYS:
            raise ValueError
        with (self.root / 'preferences.lock').open('a') as lock:
            collector.lock_file(lock)
            prefs = read_json(self.prefs, {})
            prefs[name] = value
            collector.save(self.prefs, prefs)


class Host(ThreadingHTTPServer):
    def __init__(self, root):
        self.stand = Stand(root)
        self.prefix = '/' + secrets.token_urlsafe(32) + '/'
        super().__init__(('127.0.0.1', 0), Handler)
        self.host = f'127.0.0.1:{self.server_port}'
        self.url = 'http://' + self.host + self.prefix


class DesktopHost(Host):
    def service_actions(self):
        # Poll even when no browser is connected, including after sleep.
        self.stand.check()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Never record session URLs.

    def reply(self, data, kind='application/json', status=200):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; "
                         "base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'; object-src 'none'")
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        return self.headers.get('Host') == self.server.host and self.path.startswith(self.server.prefix)

    def do_GET(self):
        if not self.allowed():
            return self.reply({}, status=404)
        name = self.path[len(self.server.prefix):]
        if not name:
            page = (WEB / 'index.html').read_text(encoding='utf-8')
            page = page.replace("default-src 'none';", "default-src 'none'; connect-src 'self';")
            page = page.replace('<script src="ui.js">', '<script src="host.js"></script><script src="ui.js">')
            return self.reply(page.encode(), 'text/html; charset=utf-8')
        if name == 'host.js':
            prefs = read_json(self.server.stand.prefs, {})
            script = (HERE / 'host.js').read_text(encoding='utf-8')
            if isinstance(self.server, DesktopHost):
                script = script.replace('/*TRAY*/false', 'true')
            return self.reply(script.replace('/*PREFERENCES*/{}', json.dumps(prefs)).encode(),
                              'text/javascript; charset=utf-8')
        if name in ASSETS:
            return self.reply(ASSETS[name].read_bytes(), TYPES[ASSETS[name].suffix])
        self.reply({}, status=404)

    def do_POST(self):
        if (not self.allowed() or self.path != self.server.prefix + 'api'
                or self.headers.get('Origin') != 'http://' + self.server.host
                or self.headers.get('Content-Type') != 'application/json'):
            return self.reply({}, status=403)
        stand = self.server.stand
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 4_194_304:
                return self.reply({}, status=413)
            msg = json.loads(self.rfile.read(size))
            action = msg['action']
            if action == 'state':
                return self.reply(stand.state(msg.get('key')))
            if action in ('refresh', 'monitor'):
                stand.refresh(action)
                return self.reply(stand.state(None))
            if action == 'schedule':
                stand.auto = toggle()
                return self.reply(stand.state(None))
            if action == 'write':
                stand.store(msg['key'], msg['value'])
                return self.reply({})
            if action == 'detail' and re.fullmatch(r'[0-9]{1,18}', msg['id']):
                return self.reply(collector.archive_detail(stand.root, msg['id']))
            self.reply({}, status=400)
        except (KeyError, ValueError, TypeError):
            self.reply({}, status=400)
        except Exception:
            self.reply({}, status=500)


def open_window(url):
    for env in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'):
        if env not in os.environ:
            continue
        for app in ('Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'):
            browser = Path(os.environ[env]) / app
            if browser.is_file():
                subprocess.Popen([str(browser), '--app=' + url, '--window-size=1400,950'])
                return
    if not webbrowser.open(url):
        raise RuntimeError('브라우저를 열 수 없습니다.')


def serve_desktop(host, commands):
    # The native launcher owns the write end. Only a fixed open request is accepted.
    server = threading.Thread(target=host.serve_forever, args=(0.5,), daemon=True)
    server.start()
    try:
        for command in commands:
            if command.strip() == b'open':
                try:
                    open_window(host.url)
                except (OSError, RuntimeError) as exc:
                    ctypes.windll.user32.MessageBoxW(None, str(exc), '뉴스 창 열기 실패', 16)
    finally:
        host.shutdown()
        server.join()


def main():
    if '--uninstall' in sys.argv:
        remove_installed_task()
        return
    if '--desktop' in sys.argv:
        with DesktopHost(collector.ROOT) as host:
            serve_desktop(host, sys.stdin.buffer)
        return
    if '--collect' in sys.argv:
        collector.run(collector.ROOT)
        collector.backfill(collector.ROOT)
        return
    with Host(collector.ROOT) as host:
        open_window(host.url)
        host.timeout = 2
        # Polling stops when the window closes. Give suspended tabs time to resume.
        while time.monotonic() - host.stand.active < 240 or host.stand.running.locked():
            host.handle_request()


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        if os.name != 'nt' or '--collect' in sys.argv or '--uninstall' in sys.argv:
            raise
        ctypes.windll.user32.MessageBoxW(None, f'앱을 열 수 없습니다.\n{exc}', '화장품 뉴스 스탠드', 16)
