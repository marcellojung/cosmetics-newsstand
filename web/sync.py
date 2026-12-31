"""Seed once from the private desktop archive or refresh the two live feeds."""
import argparse
from datetime import date
import json
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'shared'))
import collector

NEWS_FIELDS = ('schema', 'items', 'editions', 'published', 'sources', 'status', 'updated', 'attempt')


def split(db):
    # Explicit allowlist: the monitor feed must never include the full desktop DB.
    news = {key:db[key] for key in NEWS_FIELDS if key in db}
    if not {'items', 'editions', 'sources'} <= news.keys():
        raise ValueError('No existing news edition')
    return {'news':news, 'sanctions':db['sanctions']}


def workbook_records(path):
    import openpyxl
    book = openpyxl.load_workbook(path, data_only=True, keep_links=False)
    unique = {}
    for sheet in book:
        name = sheet.title.strip()
        if not re.fullmatch(r'20[0-9]{2}\s*공고', name):
            continue
        if sheet['A2'].value not in ('공고일','처분일') or sheet['C2'].value != '업체명':
            raise ValueError('Unexpected columns in '+name)
        merged = {}
        for span in sheet.merged_cells.ranges:
            if span.min_row>=3 and span.min_col==span.max_col and span.min_col<=10:
                for n in range(span.min_row+1,span.max_row+1):
                    merged[n,span.min_col] = sheet.cell(span.min_row,span.min_col).value
        for n,row in enumerate(sheet.iter_rows(min_row=3,max_col=10,values_only=True),3):
            if not any(row):
                continue
            values = [merged.get((n,j),v) for j,v in enumerate(row,1)]
            if isinstance(values[0],date):
                values[0]=values[0].strftime('%Y-%m-%d')
            values=tuple(str(v if v is not None else '').strip() for v in values)
            if values[0]:
                date.fromisoformat(values[0])
            entry=unique.setdefault(values,dict(zip(('d','kind','co','n','prod','why','cat','media','act','period'),values),
                                                when=sheet['A2'].value,ref=[]))
            entry['ref'].append(f'{name} {n}행')
    book.close()
    if not unique:
        raise ValueError('No archive sheets found')
    return list(unique.values())


class Feeds:
    def __init__(self):
        project=os.environ['SUPABASE_URL']
        key=os.environ['SUPABASE_PUBLISHABLE_KEY']
        self.token=os.environ['STAND_WRITER_TOKEN']
        if not re.fullmatch(r'https://[a-z0-9]{20}\.supabase\.co',project) or not key.startswith('sb_publishable_'):
            raise ValueError('Check collector configuration')
        self.url=project+'/rest/v1/rpc/stand_sync'
        self.headers={'apikey':key,'Content-Type':'application/json'}

    def request(self,operation,feeds=None):
        batch={'operation':operation,'credential':self.token,'feeds':feeds}
        response=requests.post(self.url,headers=self.headers,json=batch,timeout=90,allow_redirects=False)
        if response.status_code!=200:
            raise RuntimeError(f'{operation} failed ({response.status_code})')
        return response.json()

    def load(self):
        rows=self.request('load')
        if not rows or set(rows)!={'news','sanctions'}:
            raise RuntimeError('Seed data missing. No data was written.')
        return {**rows['news'],'sanctions':rows['sanctions']}

    def write(self,feeds,initial=False):
        if self.request('seed' if initial else 'write',feeds) is not True:
            raise RuntimeError('Write not confirmed')


def report_sources(current):
    # Allowlisted source IDs only. Do not copy remote content to public workflow logs.
    failures=[k for k in collector.SOURCES if current['status'].get(k,{}).get('error')]
    names=[collector.SOURCES[k][0] for k in failures]
    if current['sanctions'].get('error'):
        failures.append('sanctions')
        names.append('식약처 행정처분')
    if os.getenv('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'],'a',encoding='utf8') as out:
            print('sources='+','.join(failures),file=out)
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a',encoding='utf8') as out:
            print('### 수집 결과',file=out)
            print('미갱신 출처 — '+', '.join(names) if names else '모든 출처의 수집 상태가 정상입니다.',file=out)
            if names:
                print('실패한 출처는 이전 자료를 유지합니다.',file=out)
    return failures


def daily(remote):
    prior=remote.load()
    with TemporaryDirectory() as tmp:
        root=Path(tmp)
        path=root/'archive.json'
        collector.save(path,prior)
        collector.run(root)
        collector.backfill(root)
        current=json.loads(path.read_text(encoding='utf-8'))
        if not current['sanctions'].get('records') or not current.get('items'):
            raise RuntimeError('Empty result. Existing feeds preserved.')
        if current!=prior:
            remote.write(split(current))
        if report_sources(current):
            raise RuntimeError('Partial outage. See the next scheduled retry.')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--daily',action='store_true')
    mode.add_argument('--seed',type=Path,metavar='ARCHIVE_JSON')
    parser.add_argument('--xlsx',type=Path)
    parser.add_argument('--upload',action='store_true')
    args=parser.parse_args()
    if args.daily:
        daily(Feeds())
    else:
        feeds=split(json.loads(args.seed.read_text(encoding='utf-8')))
        if args.xlsx:
            feeds['archive']=workbook_records(args.xlsx)
        print('Articles',len(feeds['news']['items']),'Notices',len(feeds['sanctions']['records']),
              'Events',len(feeds['sanctions']['changes']),'Historical rows',len(feeds.get('archive',[])))
        if args.upload:
            Feeds().write(feeds,initial=True)
