from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import collector
import sanctions as s

NOW = datetime(2026,12,28,6,0,tzinfo=collector.KST)


def fixture(number='100', total=1, category='C'):
    return f'''
    <select name="searchTypeCode"><option value="{category}" selected>화장품</option></select>
    <span>총 {total}건</span>
    <table><tbody><tr>
    <td>1</td><td><span class="s-th">업체명</span>
    <a href="/pbp/CCBAO01/getItem?searchTypeCode=C&amp;dispsApplySeq={number}">예시업체</a></td>
    <td><span class="s-th">품목명</span></td>
    <td><span class="s-th">처분명</span>해당 품목 광고업무정지 * 예시토너</td>
    <td>2026-12-10</td><td>2027-06-23</td></tr></tbody></table>'''


class MonitoringTests(TestCase):
    def setUp(self):
        self.one=s.page(fixture())[1][0]
        self.base=s.update({}, {'100':self.one}, NOW.isoformat())

    def test_two_pages(self):
        with patch.object(s.time,'sleep'),patch.object(s,'_read',side_effect=[fixture('100',2),fixture('101',2)]) as reader:
            result=s.collect()
            self.assertEqual(list(result),['100','101'])
            self.assertIn('searchTypeCode=C&page=2',reader.call_args.args[0])
            self.assertIn('예시토너',result['100']['action'])
            self.assertEqual(result['100']['product'],'')
            self.assertNotEqual(result['100']['date'],result['100']['until'])

    def test_incomplete_or_wrong_filter(self):
        for pages in ([fixture(category='A')],[fixture(total=2)]*2,
                      [fixture(total=2),fixture('101',3)],['no table'],[fixture(total=0)]):
            with self.subTest(first=pages[0][:90]),patch.object(s.time,'sleep'),patch.object(s,'_read',side_effect=pages):
                result=s.refresh(self.base,NOW+timedelta(days=1))
                self.assertTrue(result['error'])
                for key in ('records','changes','last'):
                    self.assertEqual(result[key],self.base[key])

    def test_events(self):
        self.assertEqual(self.base['changes'],[])
        newer=dict(self.one,id='101')
        edit=dict(self.one,action='변경된 처분명')
        result=s.update(self.base,{'100':edit,'101':newer},'t1')
        self.assertEqual([c['event'] for c in result['changes']],['changed','new'])
        self.assertEqual(result['changes'][0]['before']['action'],self.one['action'])
        same=s.update(result,{'101':newer,'100':edit},'t2')
        self.assertEqual(result['changes'],same['changes'])
        missing=s.update(same,{'101':newer},'t3')
        again=s.update(missing,{'101':newer},'t4')
        back=s.update(again,{'101':newer,'100':edit},'t5')
        self.assertEqual([c['event'] for c in back['changes']],['changed','new','missing','returned'])
        self.assertNotIn('missing',back['records']['100'])
        self.assertEqual(back['records']['100']['first'],NOW.isoformat())

    def test_schedule(self):
        self.assertFalse(s.due(self.base,NOW+timedelta(hours=23,minutes=59)))
        self.assertTrue(s.due(self.base,NOW+timedelta(days=1)))
        self.assertTrue(s.due(dict(self.base,error='timeout'),NOW+timedelta(hours=1)))

    def test_detail(self):
        html='<table><tr><th>업종</th><td>화장품책임판매</td></tr><tr><th>위반내용</th><td>예시</td></tr><tr><th>근거법령</th><td>근거</td></tr></table>'
        self.assertEqual(s.parse_detail(html)['violation'],'예시')
        with self.assertRaises(ValueError):
            s.parse_detail(html.replace('화장품책임판매','의약품'))
        with self.assertRaises(ValueError):
            s.detail('100&other=1')

    def test_install_and_manual(self):
        with TemporaryDirectory() as root, patch.object(s,'_read',return_value=fixture()) as reader, patch.object(collector,'gather') as news:
            file=Path(root)/'archive.json'
            db=collector.merge({},dict(beautynury=[dict(title='테스트 기사',url='https://www.beautynury.com/news/view/100')]),datetime.now(collector.KST))
            collector.save(file,db)
            result=collector.run(Path(root),monitor_only=True)
            self.assertEqual(result['items'],db['items'])
            self.assertEqual(result['sanctions']['count'],1)
            news.assert_not_called()
            reader.assert_called_once()
