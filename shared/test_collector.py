import unittest
from datetime import datetime, timedelta
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch
import collector as c


class DailyTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026,12,28,6,0,tzinfo=c.KST)
        self.a = dict(title="뷰티 기사",url="https://www.beautynury.com/news/view/123", date="2026-12-27")
        self.feed = dict(beautynury=[self.a,dict(self.a,url=self.a["url"]+"?utm_source=search")])

    def test_archive(self):
        db = c.merge({},self.feed,self.now)
        self.assertEqual(len(db['items']),1)
        self.assertEqual(sorted(db['editions']),['2026-12-27','2026-12-28'])
        c.merge(db,{},self.now+timedelta(days=1))
        self.assertNotIn('2026-12-29',db['editions'])
        self.assertEqual(db['updated'][:10],'2026-12-28')
        self.assertEqual(len(db['items']),1)
        self.assertTrue(db['status']['beautynury']['error'])

    def test_due(self):
        db = c.merge({},self.feed,self.now)
        for s in db['status'].values():
            s['error']=''
        self.assertFalse(c.due(db,self.now+timedelta(hours=23,minutes=59)))
        self.assertTrue(c.due(db,self.now+timedelta(days=1)))
        self.assertTrue(c.due(db,self.now+timedelta(days=5)))
        db['status']['beautynury']['error']='Timeout'
        self.assertTrue(c.due(db,self.now+timedelta(hours=1)))

    def test_safe_links(self):
        for url in ('javascript:alert(1)','https://beautynury.com.example.net/','file:///'):
            self.assertIsNone(c.clean("beautynury",dict(self.a,url=url),"2026-12-28"))

    def test_persist(self):
        with TemporaryDirectory() as directory, patch.object(c.sanctions,'refresh',return_value=dict(attempt=datetime.now(c.KST).isoformat())), patch.object(c,'gather',return_value=self.feed) as gather:
            first = c.run(Path(directory))
            self.assertEqual(c.run(Path(directory)),first)
            self.assertEqual(gather.call_count,1)
            self.assertEqual(len(c.run(Path(directory),True)['items']),1)
            self.assertEqual(gather.call_count,2)
