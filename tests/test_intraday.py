from datetime import datetime, timedelta
from unittest import TestCase
from unittest.mock import patch
import server as s

NOW=datetime(2026,12,7,10,2,0,tzinfo=s.CHINA)
def row(symbol, stamp, price, prev, high='8.60', low='7.04'):
    q=['']*50
    for pos,val in {2:symbol[2:],3:price,4:prev,30:stamp,47:high,48:low}.items(): q[pos]=val
    return 'v_'+symbol+'="'+ '~'.join(q)+'";'
class IntradayTests(TestCase):
    def test_closed_is_not_live_and_does_not_fetch(self):
        for when in [NOW-timedelta(days=1),NOW.replace(hour=15),NOW.replace(hour=9,minute=29)]:
            with patch('server.fetch_quotes') as fetch:
                self.assertEqual(s.intraday('600839',when)['state'],'closed')
                fetch.assert_not_called()
    def test_pair_parses_and_tracks_the_official_benchmarks(self):
        for stock,index in [('sh600839','sh000002'),('sz000001','sz399107')]:
            payload=row(stock,'20261207100140','8.22','7.82')+row(index,'20261207100142','3794.68','3842.15','-1','-1')
            quotes=s.parse_quotes(payload,stock,index)
            with patch('server.fetch_quotes',return_value=quotes) as fetch:
                out=s.intraday(stock,NOW)
                fetch.assert_called_once_with(stock,index)
            self.assertEqual((out['state'],out['stock']['price'],out['index']['price']),('live','8.22','3794.68'))
    def test_stale_future_and_misaligned_samples_are_not_live(self):
        for bad in ['20261204161427','20261207095900','20261207100300','20261207100031']:
            payload=row('sh600839','20261207100150','8.22','7.82')+row('sh000002',bad,'3794.68','3842.15')
            with patch('server.fetch_quotes',return_value=s.parse_quotes(payload,'sh600839','sh000002')):
                self.assertEqual(s.intraday('600839',NOW)['state'],'stale')
    def test_single_stock_quote_uses_valid_timestamp_without_requiring_index_or_limits(self):
        for stamp, now, state in [
            ("20261207100155", NOW, "live"),
            ("20261207113002", NOW.replace(hour=12), "lunch"),
            ("20261207150003", NOW.replace(hour=15,minute=6), "settled"),
            ("20261207100100", NOW.replace(hour=15,minute=6), "unavailable"),
            ("20261204150000", NOW, "unavailable"),
            ("20261207100300", NOW, "unavailable"),
        ]:
            payload = row("sh600839",stamp,"8.22","7.82","0","0")
            with patch("server.quote_payload",return_value=payload) as src:
                actual=s.stock_quote("600839",now)
                src.assert_called_once_with("sh600839")
                self.assertEqual(actual["state"],state)
                if state!="unavailable":
                    self.assertEqual((actual["price"],actual["prev"]),("8.22","7.82"))
    def test_lunch_uses_that_mornings_aligned_noon_pair(self):
        payload = (row("sh600839", "20261207113002", "8.22", "7.82")
                   + row("sh000002", "20261207113000", "3794.68", "3842.15"))
        with patch("server.fetch_quotes", return_value=s.parse_quotes(payload, "sh600839", "sh000002")):
            for hm in [(11,31), (12,59)]:
                out = s.intraday("600839", NOW.replace(hour=hm[0], minute=hm[1]))
                self.assertEqual(out["state"], "lunch")
                self.assertEqual((out["benchmark"], out["stock"]["price"], out["index"]["price"]),
                                 ("000002", "8.22", "3794.68"))
                self.assertEqual(out["asOf"], "2026-12-07T11:30:00+08:00")
            self.assertEqual(s.intraday("600839", NOW.replace(hour=13, minute=0))["state"], "stale")

    def test_lunch_rejects_stale_future_or_unpaired_noon_quotes(self):
        cases = [
            ("20261204113000", "20261207113000", 12, 0),
            ("20261207112859", "20261207113000", 12, 0),
            ("20261207113006", "20261207113000", 11, 30),
            ("20261207113101", "20261207112959", 12, 0),
            ("20261207113200", "20261207113159", 12, 0),
        ]
        for stock_time, index_time, h, m in cases:
            with self.subTest(stock_time=stock_time, index_time=index_time):
                payload = (row("sh600839", stock_time, "8.22", "7.82")
                           + row("sh000002", index_time, "3794.68", "3842.15"))
                with patch("server.fetch_quotes", return_value=s.parse_quotes(payload, "sh600839", "sh000002")):
                    self.assertEqual(s.intraday("600839", NOW.replace(hour=h, minute=m))["state"], "stale")

    def test_invalid_limits_fail_closed(self):
        payload=row('sh600839','20261207100150','8.22','7.82','0','7.04')+row('sh000002','20261207100148','3794.68','3842.15')
        with self.assertRaises(s.DataError):
            s.parse_quotes(payload,'sh600839','sh000002')
