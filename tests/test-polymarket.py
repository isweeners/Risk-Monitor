"""Offline fixture tests; no real market probabilities are embedded in the site."""
import importlib.util
import pathlib
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("sync",pathlib.Path(__file__).parent.parent/"sync-polymarket.py")
sync=importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)
NOW=1798800000

def fixture(question,slug,**updates):
    return dict(question=question,slug=slug,active=True,closed=False,acceptingOrders=True,
                endDate=sync.utc(NOW+30*86400),outcomes='["Yes","No"]',clobTokenIds='["123","456"]',
                liquidityNum=50000,volume24hr=12000,bestBid=.41,bestAsk=.43,**{}) | updates

class Test(unittest.TestCase):
    def test_filters(self):
        topic=sync.TOPICS["war"][0]
        event={"slug":"russia-ukraine-ceasefire"}
        market=fixture("Russia and Ukraine ceasefire by January?","russia-ukraine-ceasefire")
        valid=sync.candidate(market,event,topic,NOW)
        self.assertEqual(valid["probability"],42)
        self.assertEqual(valid["spread"],2)
        for patch in [{"liquidityNum":4999},{"volume24hr":499},{"bestAsk":.60},{"closed":True},{"active":False},{"endDate":sync.utc(NOW-1)},{"question":"Russia Ukraine football game?"},{"outcomes":'["No","Yes"]'},{"clobTokenIds":'["bad","456"]'}]:
            self.assertIsNone(sync.candidate(market|patch,event,topic,NOW),patch)
    def test_collection(self):
        fixture_events={
            "Russia Ukraine ceasefire":fixture("Russia Ukraine ceasefire by January?","russia-ukraine-ceasefire"),
            "Nvidia stock":fixture("Nvidia stock above threshold in January?","nvidia-stock-market"),
            "US recession":fixture("US recession in 2027?","us-recession"),
        }
        def fetch(base,path,params=None):
            if base==sync.GAMMA:
                if path=="/public-search":
                    m=fixture_events.get(params["q"])
                    return {"events":[{"id":"99","slug":m["slug"],"markets":[m]}]} if m else {"events":[]}
                raise AssertionError(path)
            self.assertEqual(path,"/v2/prices-history")
            self.assertEqual(params["token_id"],"123")
            return {"data":[{"timestamp":NOW-sync.WEEK,"price":.35},{"timestamp":NOW-300,"price":.40}]}
        d=sync.collect(NOW,fetch)
        self.assertEqual(len(d["groups"]["war"]["markets"]),1)
        self.assertEqual(len(d["groups"]["ai"]["markets"]),2)
        for g in d["groups"].values():
            self.assertEqual(g["status"],"ok")
            self.assertEqual(g["markets"][0]["change7d"],5)
            self.assertNotIn("_token",g["markets"][0])
        def fail(*_): raise OSError("unavailable")
        stale=sync.collect(NOW+3600,fail,d)
        self.assertEqual(stale["groups"]["war"]["status"],"stale")
        self.assertEqual(stale["groups"]["war"]["asOf"],d["groups"]["war"]["asOf"])
        self.assertEqual(stale["groups"]["war"]["markets"],d["groups"]["war"]["markets"])
        with tempfile.TemporaryDirectory() as tmp:
            p=pathlib.Path(tmp)/"site/data/polymarket.json"
            sync.atomic_write(p,d)
            self.assertEqual(p.stat().st_mode & 0o777,0o644)
            self.assertIn('"schemaVersion":1',p.read_text())
    def test_insufficient_history(self):
        h,d=sync.read_history("123",NOW,lambda *_:{"data":[{"timestamp":NOW-86400,"price":.4},{"timestamp":NOW-600,"price":.5},{"timestamp":NOW+100,"price":.6},{"timestamp":NOW-100,"price":"nan"}]})
        self.assertEqual(len(h),2)
        self.assertIsNone(d)
    def test_event_fallback(self):
        market=fixture("Russia Ukraine ceasefire by January?","russia-ukraine-ceasefire")
        def fetch(base,path,params=None):
            return {"events":[{"id":"99","slug":market["slug"]}]} if path=="/public-search" else {"slug":market["slug"],"markets":[market]}
        cards,errors=sync.discover(sync.TOPICS["war"][0],NOW,fetch)
        self.assertEqual(len(cards),1)
        self.assertFalse(errors)

if __name__=="__main__": unittest.main()
