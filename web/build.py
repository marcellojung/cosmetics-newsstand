"""Emit an allowlisted Pages bundle. No user data, archives or service keys."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
SHARED = HERE.parent/'shared/web'
OUT = HERE.parent/'dist/site'

def build(url, key):
    if not re.fullmatch(r'https://[a-z0-9]{20}\.supabase\.co', url):
        raise ValueError('Expected the Supabase project URL')
    if not re.fullmatch(r'sb_publishable_[a-zA-Z0-9_-]{12,}', key):
        raise ValueError('Only the public sb_publishable_ key belongs in Pages')
    OUT.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUT.parent) as folder:
        site = Path(folder)
        for name in ['style.css','fonts.css','news.js','skincare.png']:
            shutil.copyfile(SHARED/name, site/name)
        (site/'fonts').mkdir()
        for path in (SHARED/'fonts').iterdir():
            if path.suffix in ['.woff2','.txt']:
                shutil.copyfile(path,site/'fonts'/path.name)
        shutil.copyfile(HERE/'portal.css',site/'portal.css')
        (site/'.nojekyll').touch()
        subprocess.run(['node_modules/.bin/esbuild', 'main.js', '--bundle',
                        '--minify','--target=es2020', '--outfile='+str(site/'portal.js'),
                        '--define:PROJECT_URL='+json.dumps(url),
                        '--define:PUBLISHABLE_KEY='+json.dumps(key)],cwd=HERE,check=True)
        # Reload changed scripts and styles when the new HTML reaches the browser.
        html = (HERE/'index.html').read_text().replace('PROJECT_ORIGIN',url)
        for name in ('portal.js','news.js','portal.css','style.css','fonts.css'):
            version = hashlib.sha256((site/name).read_bytes()).hexdigest()[:16]
            html = html.replace(f'"{name}"', f'"{name}?v={version}"')
        (site/'index.html').write_text(html)
        if OUT.exists():
            shutil.rmtree(OUT)
        site.rename(OUT)

if __name__=='__main__':
    build(os.environ['SUPABASE_URL'],os.environ['SUPABASE_PUBLISHABLE_KEY'])
