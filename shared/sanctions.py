"""Monitor the public MFDS cosmetics administrative action list, independently of news."""
from datetime import date, datetime, timedelta
from urllib.parse import urlencode
from bs4 import BeautifulSoup
import re
import time

from press import _read

BASE = 'https://nedrug.mfds.go.kr/pbp/CCBAO01/'
SOURCE = BASE + 'getList?searchTypeCode=C'
FIELDS = ('company', 'product', 'action', 'date', 'until')


def page(html):
    soup = BeautifulSoup(html, 'html.parser')
    selected = soup.select_one('[name=searchTypeCode] option[selected]')
    if not selected or selected.get('value') != 'C' or '화장품' not in selected.get_text():
        raise ValueError('품목구분 확인 실패')
    count = re.search(r'총\s*([\d,]+)\s*건', soup.get_text(' ', strip=True))
    if not count:
        raise ValueError('전체 건수 확인 실패')
    total = int(count[1].replace(',', ''))
    result = []
    for tr in soup.select('table tbody tr'):
        cells = tr.find_all('td', recursive=False)
        if len(cells) != 6:
            continue
        link = cells[1].find('a')
        match = re.search(r'dispsApplySeq=(\d+)',str(link))
        if not match:
            raise ValueError('원문 번호 확인 실패')
        if 'searchTypeCode=C' not in str(link):
            raise ValueError('화장품 원문 확인 실패')
        fields = []
        for cell in cells[1:]:
            for heading in cell.select('.s-th'):
                heading.decompose()
            fields.append(' '.join(cell.get_text(' ', strip=True).split()))
        row = dict(zip(FIELDS, fields), id=match[1])
        if not row['company'] or not row['action']:
            raise ValueError('업체 또는 처분명 확인 실패')
        for field in ('date','until'):
            date.fromisoformat(row[field])
        result.append(row)
    if not result or not total:
        raise ValueError('공개 목록 비어 있음')
    return total, result


def collect():
    all_rows = {}
    total = None
    for number in range(1, 101):
        url = SOURCE + '&' + urlencode(dict(page=number,limit=50))
        count, rows = page(_read(url))
        if total is None:
            total = count
        if total != count:
            raise ValueError('확인 중 원본 건수 변동')
        for row in rows:
            if row['id'] in all_rows:
                raise ValueError('중복 페이지 또는 중복 공고')
            all_rows[row['id']] = row
        if len(all_rows) == total:
            return all_rows
        time.sleep(0.5)
    raise ValueError('목록 건수 불일치')


def due(previous, now):
    if not previous.get('attempt'):
        return True
    attempt = datetime.fromisoformat(previous['attempt'])
    six = now.replace(hour=6,minute=0,second=0,microsecond=0)
    if six > now:
        six -= timedelta(days=1)
    return attempt < six or (bool(previous.get('error')) and now-attempt >= timedelta(hours=1))


def update(previous, current, stamp):
    baseline = not previous.get('last')
    records = dict(previous.get('records', {}))
    changes = list(previous.get('changes', []))
    for key, item in current.items():
        old = records.get(key)
        event = None
        if not old:
            if not baseline:
                event = 'new'
        elif old.get('missing'):
            event = 'returned'
        elif any(old[k] != item[k] for k in FIELDS):
            event = 'changed'
        if event:
            changes.append(dict(id=key, at=stamp, event=event,
                                before={k:old[k] for k in FIELDS} if old else None,
                                after={k:item[k] for k in FIELDS}))
        records[key] = dict(item, first=old['first'] if old else stamp, lastSeen=stamp,
                            revision=stamp if event or not old else old['revision'])
        if old and old.get('details'):
            records[key]['details'] = old['details']
    for key in records.keys()-current.keys():
        old = records[key]
        if not old.get('missing'):
            records[key] = dict(old, missing=stamp, revision=stamp,
                                lastSeen=old.get('lastSeen') or previous.get('last'))
            changes.append(dict(id=key, at=stamp, event='missing',
                                before={k:old[k] for k in FIELDS}, after=None))
    return dict(last=stamp,attempt=stamp,baseline=previous.get('baseline') or stamp,
                records=records,changes=changes,count=len(current),error='')


def refresh(previous, now):
    stamp = now.isoformat(timespec='seconds')
    try:
        return update(previous, collect(), stamp)
    except Exception as exc:
        # Only a complete snapshot may supersede previously confirmed records.
        reason = str(exc)[:80] if type(exc) is ValueError else type(exc).__name__
        return dict(previous,attempt=stamp,error=reason)


def parse_detail(html):
    soup = BeautifulSoup(html, 'html.parser')
    values = {}
    columns = {'위반내용':'violation', '근거법령':'law', '업체명':'company', '업종':'industry'}
    for row in soup.select('table tr'):
        cells = row.find_all(['th','td'],recursive=False)
        for left, right in zip(cells, cells[1:]):
            key = ''.join(left.get_text().split())
            if key not in columns or right.name != 'td':
                continue
            value = ' '.join(right.get_text(' ',strip=True).split())
            if value:
                values[columns[key]] = value
    if '화장품' not in values.get('industry','') or not values.get('violation'):
        raise ValueError('위반내역 확인 실패')
    return values


def detail(number):
    if not re.fullmatch(r'\d{1,18}',number):
        raise ValueError('원문 번호 확인 실패')
    url = BASE + 'getItem?' + urlencode(dict(dispsApplySeq=number,searchTypeCode='C'))
    return parse_detail(_read(url))


def needs_detail(record):
    versions = record.get('details', [])
    return not versions or (not record.get('missing') and
                            versions[-1]['revision'] != record['revision'])


def snapshot(record, fields, stamp):
    # Require the company in the official detail to match the retained listing.
    normalize = lambda s: re.sub(r'\s+|주식회사|\(주\)|㈜|유한회사|\(유\)', '', s).casefold()
    name = normalize(fields.get('company', ''))
    if not name or name != normalize(record['company']) or not fields.get('violation'):
        raise ValueError('상세 업체명 또는 위반 내용 확인 실패')
    return dict(fields, at=stamp, revision=record['revision'])


if __name__ == '__main__':
    import sys
    import json
    print(json.dumps(detail(sys.argv[1]), ensure_ascii=False))
