import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import sync

class FeedTests(unittest.TestCase):
    def setUp(self):
        self.db={'items':{'u':{'title':'news'}},'published':{},'editions':{},'sources':{},
                 'watchlist':['private'],'status':{},'preferences':{'secret':'private'},
                 'sanctions':{'records':{'1':{'action':'private'}},'changes':[]},'archive':['private']}

    def test_news_is_separate(self):
        result=sync.split(self.db)
        self.assertNotIn('private',json.dumps(result['news']))
        self.assertEqual(set(result),{'news','sanctions'})

    def test_missing_seed_stops_collection(self):
        remote=Mock()
        remote.load.side_effect=RuntimeError('missing')
        with self.assertRaises(RuntimeError):
            sync.daily(remote)
        remote.write.assert_not_called()

    def test_daily_preserves_history_and_ignores_workbook(self):
        remote=Mock()
        remote.load.return_value=self.db
        def update(root):
            p=root/'archive.json'
            d=json.loads(p.read_text())
            d['sanctions']['changes'].append({'event':'new'})
            sync.collector.save(p,d)
        with patch.object(sync.collector,'run',side_effect=update), patch.object(sync.collector,'backfill'):
            sync.daily(remote)
        sent=remote.write.call_args.args[0]
        self.assertEqual(sent['sanctions']['changes'],[{'event':'new'}])
        self.assertNotIn('archive',sent)
        self.assertNotIn('sanctions',sent['news'])

    def test_no_overwrite_on_failure(self):
        remote=Mock()
        remote.load.return_value=self.db
        with patch.object(sync.collector,'run',side_effect=RuntimeError('network')),self.assertRaises(RuntimeError):
            sync.daily(remote)
        remote.write.assert_not_called()

if __name__=='__main__':
    unittest.main()
