"""Bundle app resources and, when available, a private review edition outside Git."""
import base64
import json
from pathlib import Path
import plistlib
import re
import shutil
import sys
from collector import ROOT, catalog, save

app = Path('dist/화장품 뉴스 스탠드.app/Contents')
res = app / 'Resources'
res.mkdir(parents=True, exist_ok=True)
with (app / 'Info.plist').open('wb') as f:
    plistlib.dump(dict(CFBundleExecutable="Stand", CFBundleName="화장품 뉴스 스탠드",
        CFBundleDisplayName="화장품 뉴스 스탠드", CFBundleIdentifier="local.cosmeticsnewsstand.app",
        CFBundleVersion="1", CFBundleShortVersionString="1.0", CFBundlePackageType="APPL",
        CFBundleIconFile="Icon", LSMinimumSystemVersion="14.0", NSHighResolutionCapable=True,
        NSPrincipalClass="NSApplication",LSApplicationCategoryType="public.app-category.news"), f)
for name in ('collector.py','press.py','notices.py','sanctions.py'):
    shutil.copyfile(name,res/name)
shutil.copytree('web',res/'web',dirs_exist_ok=True)
(res/'python.txt').write_text(sys.executable)
save(res/'empty.json',dict(items={},editions={},sources=catalog()))
(res/'review.json').unlink(missing_ok=True)

def embed(name, mime):
    data = base64.b64encode((Path('web')/name).read_bytes()).decode()
    return 'data:'+mime+';base64,'+data

if '--review' in sys.argv:
    db = json.loads((ROOT/'archive.json').read_text(encoding='utf-8'))
    db['review'] = True
    html = Path('web/index.html').read_text()
    for name in ['fonts.css','style.css']:
        css = Path('web',name).read_text()
        css = re.sub(r'url\((fonts/[^)]+)\)',lambda m:'url('+embed(m[1],'font/woff2')+')',css)
        html = html.replace(f'<link rel="stylesheet" href="{name}">','<style>'+css+'</style>')
    html = html.replace('<script src="news.js">','<script>window.initial='+
        json.dumps(db,ensure_ascii=False).replace('<',r'\u003c')+';</script><script src="news.js">')
    for name in ('news.js','tracker.js','monitor.js','ui.js'):
        html = html.replace(f'<script src="{name}"></script>', '<script>'+Path('web',name).read_text()+'</script>')
    Path('dist/Newsstand-Review.html').write_text(html.replace('src="skincare.png"','src="'+embed('skincare.png','image/png')+'"'))
    print('Review:',len(db['items']),'links',len(db['editions']),'dates')
