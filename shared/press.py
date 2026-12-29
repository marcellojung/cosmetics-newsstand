"""Read public listing pages only, keeping the publisher's links and dates."""
import re
import subprocess
import os
from pathlib import Path
from datetime import date, datetime, timedelta, timezone
from urllib.parse import parse_qs, urljoin, urlsplit

import requests
from bs4 import BeautifulSoup

SOURCES = {
    'beautynury': ('뷰티누리', 'https://www.beautynury.com/'),
    'cosinkorea': ('코스인코리아닷컴', 'https://www.cosinkorea.com/index.html'),
    'geniepark': ('주간코스메틱', 'https://www.geniepark.co.kr/'),
    'cosmorning': ('코스모닝', 'https://www.cosmorning.com/'),
}
_LISTS = {
    'beautynury': '/news/lists/cat/10',
    'cosinkorea': '/news/article_list_all.html',
    'geniepark': '/news/articleList.html?view_type=sm',
    'cosmorning': '/news/article_list_all.html',
}
_DATE = re.compile(r'(?<!\d)(20\d{2})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})(?!\d)')
_TITLE = '.title, .tit, .titles, .headline, .list_title, .article-title, .news_tit, dt, h2, h3, h4'
_SKIP = re.compile(r'^(?:\[오늘 하루,|기사보기|사진보기|더보기|바로가기|이미지$|동영상$)')
_KST = timezone(timedelta(hours=9))


def _clean(value):
    return ' '.join(value.split()).strip()


def _published(text):
    # Datelines follow the teaser, which can itself contain a calendar date.
    for match in reversed(list(_DATE.finditer(text))):
        try:
            return date(*map(int, match.groups())).isoformat()
        except ValueError:
            continue
    return ''


def _story(source, base, href):
    """A numeric ID distinguishes articles from menu, banner and paging links."""
    try:
        link = urlsplit(urljoin(base, href))
    except ValueError:
        return None
    host = urlsplit(SOURCES[source][1]).hostname
    if link.scheme not in ('http', 'https') or link.hostname not in (host, host[4:]):
        return None
    if source == 'beautynury':
        match = re.fullmatch(r'/news/view/(\d+)(?:/[\w/-]*)?', link.path)
        if match:
            # Keep the full list route but make the link stable when it rolls to page 2.
            path = re.sub(r'/page/\d+$', '/page/1', link.path)
            return match[1], f'https://{host}{path}'
    else:
        path, key = ('articleView.html', 'idxno') if source == 'geniepark' else ('article.html', 'no')
        article_id = parse_qs(link.query).get(key, [''])[0]
        if link.path == '/news/' + path and article_id.isdigit():
            return article_id, f'https://{host}/news/{path}?{key}={article_id}'
    return None


def _thumbnail(box, base):
    for tag in box.select('img, [style*="url("]'):
        style = re.search(r'''url\(['"]?([^'")]+)''', tag.get('style', ''))
        path = tag.get('data-src') or tag.get('data-original') or tag.get('src') or (style[1] if style else '')
        if not path or re.search(r'/(?:icon|ico_|blank|logo|noimg|no_img)', path, re.I):
            continue
        try:
            url = urljoin(base, path)
            parts = urlsplit(url)
            if parts.scheme in ('https', 'http') and parts.hostname:
                return url
        except ValueError:
            continue
    return ''


def _extract(anchor, base, url):
    # Geniepark uses separate image and title anchors within the same row.
    box = anchor.find_parent(['li', 'article', 'tr']) or anchor
    if box is not anchor and len(set(a['href'] for a in box.select('a[href]'))) > 3:
        box = anchor
    chunks = [_clean(s) for s in anchor.stripped_strings]
    heading = anchor.select_one(_TITLE) or anchor.select_one('strong, b')
    if heading:
        title = _clean(heading.get_text(' ', strip=True))
    elif chunks:
        title = next((s for s in chunks if len(s) >= 6), chunks[0])
    else:
        title = _clean(anchor.get('title', ''))
    title = re.sub(r'^[-·]\s*', '', title)
    title = re.split(r'\s+(?:[가-힣]{2,4}\s*(?:기자)?\s*\|\s*)?20\d\d[-.]\d\d[-.]\d\d\s+\d\d:', title)[0]
    if len(title) < 5 or len(title) > 160 or _SKIP.match(title):
        return None
    time = box.select_one('time[datetime]')
    stamp = _published(time['datetime'] if time else box.get_text(' ', strip=True))
    if not stamp:
        short = re.search(r'(?<![\d-])(\d{2})-(\d{2})\s+\d{2}:\d{2}', box.get_text(' ', strip=True))
        if short:
            today = datetime.now(_KST).date()
            for year in (today.year, today.year-1):
                try:
                    value = date(year, int(short[1]), int(short[2]))
                except ValueError:
                    continue
                if value <= today:
                    stamp = value.isoformat()
                    break
    summary = ''
    for s in chunks:
        if s not in title and title not in s and len(s) > 12 and not _DATE.search(s[-20:]):
            summary = re.sub(r'^\[코스인코리아닷컴[^]]*\]\s*', '', s)
            if len(summary) > 125:
                summary = summary[:125].rstrip() + '…'
            break
    return dict(title=title, url=url, date=stamp, image=_thumbnail(box, base), summary=summary)


def _parse(source, base, html, *, listing=True):
    soup = BeautifulSoup(html, 'html.parser')
    found = {}
    for anchor in soup.select('a[href]'):
        story = _story(source, base, anchor['href'])
        if not story:
            continue
        number, url = story
        row = _extract(anchor, base, url)
        if not row:
            continue
        prev = found.get(number)
        if prev and (bool(prev['date']), bool(prev['summary'])) >= (bool(row['date']), bool(row['summary'])):
            row, prev = prev, row
        if prev and not row['image']:
            row['image'] = prev['image']
        found[number] = row
    rows = [found[n] for n in sorted(found, key=int, reverse=True)]
    # Exclude undated sidebar rankings when the main article list has dates.
    if listing and sum(bool(row['date']) for row in rows) >= 3:
        rows = [row for row in rows if row['date']]
    return sorted(rows, key=lambda item: item['date'], reverse=True)[:40], soup


def _read(url):
    agent = 'CosmeticsNewsstand/1.0 (personal news reader)'
    try:
        response = requests.get(url, headers={'User-Agent': agent}, timeout=(5, 10))
        response.raise_for_status()
        data = response.content
    except requests.exceptions.SSLError:
        # Some issuers need the system trust store and intermediate certificates.
        # Keep TLS verification enabled using the platform trust store.
        windows = os.name == 'nt'
        curl = str(Path(os.environ['SystemRoot']) / 'System32/curl.exe') if windows else '/usr/bin/curl'
        proc = subprocess.run([curl,'-q','--fail','--silent','--show-error',
            '--location','--proto-redir','=https','--proto','=https','--max-time','18','-A',agent,url], capture_output=True,
            creationflags=subprocess.CREATE_NO_WINDOW if windows else 0)
        if proc.returncode:
            raise
        data = proc.stdout
    try:
        return data.decode('utf-8-sig')
    except UnicodeDecodeError:
        return data.decode('cp949', errors='replace')


def collect(source):
    """Use the all-news listing. Fall back to homepage if the list is unavailable."""
    home = SOURCES[source][1]
    listing = urljoin(home, _LISTS[source])
    try:
        rows, soup = _parse(source, listing, _read(listing))
    except requests.RequestException:
        rows = []
    if not rows:
        rows, _ = _parse(source, home, _read(home), listing=False)
        if not rows:
            raise ValueError(f'{SOURCES[source][0]} 기사 목록을 읽지 못했습니다.')
        return rows
    # On busy days a single page can cover less than 24 hours.
    yesterday = (datetime.now(_KST).date() - timedelta(days=1)).isoformat()
    if rows[-1]['date'] >= yesterday:
        second = next((urljoin(listing, a['href']) for a in soup.select('a[href]')
                       if a.get_text(strip=True) == '2'), None)
        if second and second != listing and urlsplit(second)[:2] == urlsplit(listing)[:2]:
            try:
                more, _ = _parse(source, second, _read(second))
            except requests.RequestException:
                more = []
            known = {row['url'] for row in rows}
            rows.extend(row for row in more if row['url'] not in known)
    return rows
