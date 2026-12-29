"""Create the portable x64 distribution on macOS or Windows using pinned wheels."""
import hashlib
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
        with ZipFile(output, 'w', ZIP_DEFLATED, compresslevel=7) as z:
            for path in sorted(root.rglob('*')):
                if path.is_file():
                    z.write(path, path.relative_to(tmp))
    checksum = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_suffix('.zip.sha256').write_text(f'{checksum}  {output.name}\n')
    print(output)


if __name__ == '__main__':
    build()
