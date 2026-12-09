import unittest
from datetime import datetime, timedelta
from unittest.mock import patch
from server import CHINA, DataError, align, symbol, suggest

class DataTests(unittest.TestCase):
    def setUp(self):
        end = datetime(2026,12,4,17,tzinfo=CHINA)
        self.now=end
        self.days=[(end-timedelta(days=i)).date().isoformat() for i in reversed(range(21))]
        self.prices=dict.fromkeys(self.days,"10.000")
        self.market=dict.fromkeys(self.days,"3900.120")
    def test_align(self):
        r=align(self.prices,self.prices,self.market,self.market,self.now)
        self.assertEqual(len(r),11)
        self.assertEqual(r[0]["date"],self.days[-11])
        self.assertEqual(r[-1]["date"],self.days[-1])
    def test_exclude_intraday(self):
        r=align(self.prices,self.prices,self.market,{},self.now.replace(hour=14))
        self.assertEqual(r[-1]["date"],self.days[-2])
        self.assertIsNone(r[-1]["proxy"])
    def test_refuse_missing_and_adjustment(self):
        absent=self.prices.copy()
        del absent[self.days[-3]]
        with self.assertRaises(DataError): align(absent,absent,self.market,{},self.now)
        adjusted=self.prices|{self.days[-3]:"9.32"}
        with self.assertRaises(DataError): align(self.prices,adjusted,self.market,{},self.now)
    def test_symbol_and_name(self):
        self.assertEqual(symbol("600839.SH"),"sh600839")
        self.assertEqual(symbol("000001"),"sz000001")
        for invalid in ["300750","688001","510300","920108"]:
            with self.assertRaises(DataError): symbol(invalid)
        with patch("server.fetch",return_value=r'v_hint="sh~600839~\u56db\u5ddd\u957f\u8679~scch~GP-A^sz~300750~XYZ~x~GP-A"'):
            self.assertEqual(suggest("四川长虹"),[{"code":"sh600839","name":"四川长虹"}])
