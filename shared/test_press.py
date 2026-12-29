"""Synthetic listing fragments. No network required."""
import unittest
from unittest.mock import patch

import requests

import press


class PressTests(unittest.TestCase):
    def test_beautynury(self):
        page = '''
        <li><a href="/news/view/112894/cat/10/page/2"><div style="background-image:url('/img/leaf.jpg')"></div>
            <strong>신규 소재로 유럽 진출</strong><p>국산 식물 추출물로 만든 소재의 첫 수출</p>
            <span>홍길동 | 2026-12-28 14:01</span></a></li>
        <a href="/news/view/112894/cat/10">인기 기사에 중복 노출</a>
        <a href="https://attacker.example/news/view/1">이 링크는 제외</a>'''
        with patch('press._read', return_value=page):
            self.assertEqual(press.collect('beautynury'), [dict(
                title='신규 소재로 유럽 진출', date='2026-12-28',
                summary='국산 식물 추출물로 만든 소재의 첫 수출',
                image='https://www.beautynury.com/img/leaf.jpg',
                url='https://www.beautynury.com/news/view/112894/cat/10/page/1')])

    def test_geniepark(self):
        html = '''
        <li><a href="articleView.html?idxno=61847"><img data-src="//cdn.geniepark.co.kr/test.jpg"></a>
        <h4><a href="./articleView.html?idxno=61847&amp;extra=1">신규 기능성 소재 개발</a></h4>
        <span>2026.12.28 15:00</span></li>'''
        with patch('press._read', return_value=html):
            item, = press.collect('geniepark')
            self.assertEqual(item['title'], '신규 기능성 소재 개발')
            self.assertEqual(item['date'], '2026-12-28')
            self.assertEqual(item['image'], 'https://cdn.geniepark.co.kr/test.jpg')
            self.assertTrue(item['url'].endswith('articleView.html?idxno=61847'))

    def test_cosinkorea_and_cosmorning(self):
        listing = '''
        <li><a href="/news/article.html?no=12">
        <img src="data:,"><div class="tit">화장품 수출 전망</div>
        <p>[코스인코리아닷컴 홍길동 기자] 2027년 2월 1일 수출 세미나 개최</p>
        <span>홍길동 기자 2026-12-28 19:20</span></a></li>
        <li><a href="/news/article.html?no=13"><dt>[오늘 하루, 12월 28일] 작은 행동</dt></a></li>'''
        for key in ('cosinkorea', 'cosmorning'):
            with self.subTest(source=key), patch('press._read', return_value=listing):
                item, = press.collect(key)
                self.assertEqual(item['date'], '2026-12-28')
                self.assertEqual(item['title'], '화장품 수출 전망')
                self.assertEqual(item['summary'], '2027년 2월 1일 수출 세미나 개최')
                self.assertEqual(item['image'], '')

    def test_fallback(self):
        with patch('press._read', side_effect=[requests.HTTPError(), '<a href="/news/articleView.html?idxno=100">날짜 없는 메인 기사</a>']):
            row, = press.collect('geniepark')
            self.assertEqual(row['date'], '')
        with patch('press._read', return_value='<p>서버 점검 중</p>'):
            with self.assertRaises(ValueError):
                press.collect('geniepark')

    def test_encoding(self):
        for codec in ('cp949', 'utf-8'):
            with self.subTest(codec=codec), patch('press.requests.get') as get:
                get.return_value.content = '화장품 소식'.encode(codec)
                self.assertEqual(press._read('https://example.org'), '화장품 소식')

    def test_pagination_and_duplicates(self):
        first = '''
        <li><a href="/news/article.html?no=92">지난 하루 주요 산업 뉴스</a><time datetime="2099-01-02"></time></li>
        <a href="?page=2">2</a>'''
        with patch('press._read', side_effect=[first, first + first.replace('no=92', 'no=91')]) as read:
            self.assertEqual(len(press.collect('cosmorning')), 2)
            self.assertEqual(read.call_count, 2)


if __name__ == '__main__':
    unittest.main()
