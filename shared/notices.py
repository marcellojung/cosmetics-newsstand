"""Extract the three public bulletin boards specified in the workbook."""
from datetime import date, datetime, timedelta, timezone
import json
from html import unescape
import re
from urllib.parse import parse_qs, urljoin, urlsplit
from bs4 import BeautifulSoup
import requests

SOURCES = {
    'mfds': ('식약처','https://www.mfds.go.kr/brd/m_74/list.do'),
    'kcia': ('대한화장품협회','https://kcia.or.kr/home/notice/notice.php'),
    'kcii': ('대한화장품산업연구원','https://www.kcii.re.kr/board/list/?board_cd=B01&page=1&param='),
}
DATE = re.compile(r'(20\d{2})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})')


def research_rows(html):
    # KCII renders its table from a JSON string in the page. Never execute site code.
    assignment = re.search(r'\b(?:var|let|const)\s+list\s*=\s*', html)
    if not assignment:
        return []
    payload, _ = json.JSONDecoder().raw_decode(html[assignment.end():])
    records = json.loads(payload) if isinstance(payload, str) else payload
    rows = []
    for record in records:
        number = str(record.get('ID',''))
        if (record.get('BOARD_CD') != 'B01' or record.get('OPEN_YN') == 'N'
                or not number.isdigit() or not record.get('TITLE')):
            continue
        stamp = record.get('REGDATE') or ''
        if stamp:
            published = datetime.fromisoformat(stamp.replace('Z','+00:00'))
            if published.tzinfo:
                published = published.astimezone(timezone(timedelta(hours=9)))
            stamp = published.date().isoformat()
        rows.append(dict(title=unescape(record['TITLE']),date=stamp,
                         url=f'https://www.kcii.re.kr/board/view/{number}?board_cd=B01&page=1',
                         summary='',image=''))
    return rows


def parse(key, html):
    if key == 'kcii':
        rows = research_rows(html)
        if rows:
            return rows
    base = SOURCES[key][1]
    soup = BeautifulSoup(html, 'html.parser')
    result = {}
    recognized = False
    for a in soup.select('a[href], a[onclick]'):
        target = a.get('href', '')
        try:
            url = urlsplit(urljoin(base,target))
        except ValueError:
            continue
        query = parse_qs(url.query)
        js = a.get('onclick','')+' '+target
        if key == 'mfds':
            number = query.get('seq',[''])[0] if url.path.endswith('view.do') else ''
            path = 'https://www.mfds.go.kr/brd/m_74/view.do?seq='
        elif key == 'kcia':
            number = query.get('no',[''])[0] if 'view' in query.get('type',[]) else ''
            path = 'https://kcia.or.kr/home/notice/notice.php?type=view&no='
        else:
            match = re.search(r'/board/view/(\d+)',js)
            number = match[1] if match else ''
            path = 'https://www.kcii.re.kr/board/view/'
        if not number.isdigit():
            match = re.search(r'''(?:view|detail|read)\w*\s*\(\s*['"]?(\d{3,})''',js,re.I)
            if not match:
                continue
            number = match[1]
        title = ' '.join(a.get_text(' ',strip=True).replace('\ufeff','').split())
        title = re.sub(r'\s*NEW$', '', title).strip()
        if len(title)<4:
            continue
        recognized = True
        row = a.find_parent(['li','tr','article']) or a.parent
        line = row.get_text(' ',strip=True)
        if key=='mfds' and not re.search(r'화장품|기능성화장|코스메틱|K-?뷰티',line,re.I):
            continue
        dates = DATE.findall(line)
        try:
            day = date(*map(int,dates[-1])).isoformat() if dates else ''
        except ValueError:
            day = ''
        link = path+number+('?board_cd=B01&page=1' if key=='kcii' else '')
        result[link] = dict(title=title,url=link,date=day,image='',summary='')
    if not recognized and not (key=='mfds' and re.search('검색 결과가 없|게시물이 없',soup.get_text())):
        raise ValueError('공지 목록 확인 불가')
    return sorted(result.values(),key=lambda x:x['date'],reverse=True)


def collect(key):
    params = {'srchWord':'화장품','srchTp':'0','page':'1'} if key=='mfds' else {}
    def get(args):
        r = requests.get(SOURCES[key][1],params=args,timeout=(5,10),
                         headers={'User-Agent':'CosmeticsNewsstand/1.0 (personal news reader)'})
        r.raise_for_status()
        try:
            html = r.content.decode('utf-8-sig')
        except UnicodeDecodeError:
            html = r.content.decode('cp949',errors='replace')
        return parse(key,html)
    try:
        return get(params)
    except (ValueError,requests.RequestException):
        if params:
            return get({})
        raise
