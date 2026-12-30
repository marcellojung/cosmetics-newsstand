"""Seed once from the private desktop archive or refresh the two live feeds."""
import argparse
from datetime import date, datetime, timezone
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
        key=os.environ['SUPABASE_SECRET_KEY']
        if not re.fullmatch(r'https://[a-z0-9]{20}\.supabase\.co',project) or not key.startswith('sb_secret_'):
            raise ValueError('Check private collector configuration')
        self.url=project+'/rest/v1/stand_feeds'
        self.headers={'apikey':key,'Content-Type':'application/json'}

    def load(self):
        response=requests.get(self.url,headers=self.headers,params={'select':'kind,payload','kind':'in.(news,sanctions)'},timeout=90,allow_redirects=False)
        if response.status_code!=200:
            raise RuntimeError(f'Read failed ({response.status_code})')
        rows={r['kind']:r['payload'] for r in response.json()}
        if set(rows)!={'news','sanctions'}:
            raise RuntimeError('Seed data missing. No data was written.')
        return {**rows['news'],'sanctions':rows['sanctions']}

    def write(self,feeds,initial=False):
        stamp=datetime.now(timezone.utc).isoformat()
        batch=[dict(kind=k,payload=v,updated_at=stamp) for k,v in feeds.items()]
        # A plain INSERT for first-time migration cannot overwrite an existing feed.
        headers=dict(self.headers)
        if not initial:
            headers['Prefer']='resolution=merge-duplicates,return=minimal'
        response=requests.post(self.url,headers=headers,json=batch,timeout=90,allow_redirects=False)
        if response.status_code not in (200,201,204):
            raise RuntimeError(f'Write failed ({response.status_code})')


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
        if current['sanctions'].get('error') or any(item.get('error') for item in current['status'].values()):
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
