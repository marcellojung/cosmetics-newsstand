"""Create the x64 installer and portable distribution on macOS or Windows using pinned wheels."""
import hashlib
import os
import struct
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from urllib.request import urlopen
from zipfile import ZipFile, ZIP_DEFLATED

BASE = Path(__file__).resolve().parents[1]
CACHE = BASE / '.build/win-cache'
RELEASE = BASE / 'dist'
PYTHON = '3.14.11'
SHA256 = '52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964'


def python_runtime(target):
    filename = f'python-{PYTHON}-embed-amd64.zip'
    archive = CACHE / filename
    if not archive.exists():
        with urlopen(f'https://www.python.org/ftp/python/{PYTHON}/{filename}', timeout=90) as src:
            data = src.read()
        if hashlib.sha256(data).hexdigest() != SHA256:
            raise RuntimeError('Invalid Python archive')
        archive.write_bytes(data)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
        raise RuntimeError('Invalid cached Python archive')
    with ZipFile(archive) as z:
        z.extractall(target)
    wheels = CACHE / 'wheels'
    wheels.mkdir(exist_ok=True)
    subprocess.run([sys.executable, '-m', 'pip', 'download', '--disable-pip-version-check',
                    '--only-binary=:all:', '--platform', 'win_amd64', '--implementation', 'cp',
                    '--python-version', '3.14', '--abi', 'cp314', '--no-deps', '--require-hashes',
                    '-r', str(BASE / 'windows/requirements.lock'), '-d', str(wheels)], check=True)
    for line in (BASE / 'windows/requirements.lock').read_text().splitlines():
        digest = line.split('sha256:')[1]
        wheel, = [w for w in wheels.glob('*.whl') if hashlib.sha256(w.read_bytes()).hexdigest() == digest]
        with ZipFile(wheel) as z:
            if any('.data/' in name for name in z.namelist()):
                raise ValueError('Wheel needs installation: ' + wheel.name)
            z.extractall(target)


def icon_resources(ico, target):
    """Turn the existing icon images into Win32 RT_ICON and RT_GROUP_ICON records."""
    def resource(kind, number, data):
        header = struct.pack('<IIHHHHIHHII', len(data), 32, 0xffff, kind, 0xffff, number,
                             0, 0x1030 if kind else 0, 0, 0, 0)
        return header + data + bytes(-len(data) % 4)

    count, = struct.unpack_from('<H', ico, 4)
    group = ico[:6]
    records = resource(0, 0, b'')
    for n in range(count):
        start = 6 + n * 16
        length, offset = struct.unpack_from('<II', ico, start + 8)
        group += ico[start:start + 12] + struct.pack('<H', n + 1)
        records += resource(3, n + 1, ico[offset:offset + length])
    target.write_bytes(records + resource(14, 1, group))


def launcher(root):
    res = root.parent / 'Newsstand.res'
    icon_resources((BASE / 'windows/Newsstand.ico').read_bytes(), res)
    subprocess.run([os.environ.get('ZIG', 'zig'), 'cc', '-target', 'x86_64-windows-gnu',
                    '-Os', '-s', '-municode', '-Wl,--subsystem,windows', '-Wall', '-Werror',
                    str(BASE / 'windows/desktop.c'), str(res), '-lshell32', '-luser32',
                    '-lole32', '-luuid', '-o', str(root / 'Newsstand.exe')], check=True)


def installer(root, output):
    # Remove only packaged files. Never recursively delete user data on uninstall.
    remove = root.parent / 'remove.nsh'
    lines = []
    for path in sorted(root.rglob('*'), reverse=True):
        name = str(path.relative_to(root)).replace('/', '\\').replace('$', '$$')
        command = 'RMDir' if path.is_dir() else 'Delete'
        lines.append(f'{command} "$INSTDIR\\{name}"')
    remove.write_text('\n'.join(lines) + '\n', encoding='utf-8-sig')
    flag = '/' if os.name == 'nt' else '-'
    definitions = dict(OUTPUT=output, VERSION=(root / 'VERSION').read_text().strip(),
                       PAYLOAD=root, REMOVE_FILES=remove)
    subprocess.run([os.environ.get('MAKENSIS', 'makensis'), flag+'V3',
                    *(f'{flag}D{k}={v}' for k,v in definitions.items()), 'installer.nsi'],
                   cwd=BASE / 'windows', check=True)


def build():
    CACHE.mkdir(exist_ok=True, parents=True)
    RELEASE.mkdir(exist_ok=True)
    name = 'cosmetics-newsstand-v' + (BASE / 'VERSION').read_text().strip() + '-windows-x64'
    output = RELEASE / (name + '.zip')
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        root = Path(tmp) / name
        python_runtime(root / 'runtime')
        files = ['VERSION', 'CHANGELOG.md', 'windows/Start.cmd', 'windows/app.py',
                 'windows/host.js', 'windows/test_app.py', 'windows/README.md', 'shared/collector.py', 'shared/press.py',
                 'shared/notices.py', 'shared/sanctions.py']
        files += [p.relative_to(BASE).as_posix() for p in (BASE / 'shared/web').rglob('*')
                  if p.suffix in ('.html','.css','.js','.png','.woff2','.txt') and not p.is_symlink()]
        for name in files:
            path = root / name
            path.parent.mkdir(exist_ok=True, parents=True)
            if name.endswith('.cmd'):
                path.write_bytes((BASE / name).read_text().replace('\n','\r\n').encode())
            else:
                shutil.copyfile(BASE / name, path)
        (root / 'Start.cmd').write_bytes(b'@echo off\r\ncall "%~dp0windows\\Start.cmd"\r\n')
        (root / 'Check.cmd').write_bytes(
            b'@echo off\r\ncd /d "%~dp0"\r\n"runtime\\python.exe" -B "windows\\test_app.py" -v\r\npause\r\n')
        (root / 'README.txt').write_bytes((root / 'windows/README.md').read_text(encoding='utf-8').encode('utf-8-sig'))
        launcher(root)
        setup = RELEASE / (output.stem + '-setup.exe')
        installer(root, setup)
        with ZipFile(output, 'w', ZIP_DEFLATED, compresslevel=7) as z:
            for path in sorted(root.rglob('*')):
                if path.is_file():
                    z.write(path, path.relative_to(tmp))
    for artifact in (output, setup):
        checksum = hashlib.sha256(artifact.read_bytes()).hexdigest()
        artifact.with_name(artifact.name + '.sha256').write_text(f'{checksum}  {artifact.name}\n')
        print(artifact)


if __name__ == '__main__':
    build()
