import json
import unittest
import notices


class Notices(unittest.TestCase):
    def test_kcii(self):
        data = [dict(ID=42,BOARD_CD='B01',TITLE='기업 모집',REGDATE='2026-12-27T16:00:00.000Z'),
                dict(ID=11,BOARD_CD='B01',TITLE='비공개',OPEN_YN='N')]
        html = '<script>var list = '+json.dumps(json.dumps(data))+';</script>'
        item, = notices.parse('kcii',html)
        self.assertEqual(item['date'],'2026-12-28')
        self.assertIn('/board/view/42?',item['url'])

    def test_mfds(self):
        html = "".join(f'<li><a href="view.do?seq={i}">{x} 관련 공지</a>2026-12-28</li>'
                       for i,x in enumerate(['식품','화장품']))
        item, = notices.parse('mfds',html)
        self.assertEqual(item['title'],'화장품 관련 공지')
        self.assertEqual(item['date'],'2026-12-28')

    def test_kcia(self):
        html = '<tr><td><a href="?type=view&amp;no=1234">협회 공지사항</a></td><td>2026-12-25</td></tr>'
        item, = notices.parse('kcia',html)
        self.assertEqual(item['date'],'2026-12-25')
        self.assertTrue(item['url'].endswith('no=1234'))

    def test_error(self):
        with self.assertRaises(ValueError):
            notices.parse('kcii','<html>점검 중</html>')
