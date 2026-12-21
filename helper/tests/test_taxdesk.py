"""Taxes withheld from pay: parsing the Daily Treasury Statement rows (Fiscal Data shapes as served on 2026-12-21)."""
import asyncio
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from engine import taxdesk as t  # noqa: E402

TGA = 'Treasury General Account (TGA)'


def row(date, today, mtd, fytd, catg=t.CATEGORY, kind='Deposits', account=TGA):
    return {'record_date': date, 'account_type': account, 'transaction_catg': catg, 'transaction_type': kind,
            'transaction_today_amt': today, 'transaction_mtd_amt': mtd, 'transaction_fytd_amt': fytd}


class Parse(unittest.TestCase):
    def test_keeps_one_clean_row_per_day_oldest_first(self):
        data = [
            # real rows from Fiscal Data, 2026-12-21 ($ millions)
            row('2026-12-17', '9525', '196985', '774783'),
            row('2025-12-17', '14743', '197453', '727796'),
            # a repeated date keeps its first row; other lines, withdrawals and missing figures are left out
            row('2025-12-17', '1', '1', '1'),
            row('2025-12-18', '6817', '204270', '734614', catg='Taxes - Corporate Income'),
            row('2025-12-18', '6817', '204270', '734614', kind='Withdrawals'),
            row('2025-12-19', 'null', '210000', '740000'),
            row('2025-12-22', '5000', None, '745000'),
        ]
        self.assertEqual(t.parse_rows(data), [('2025-12-17', 14743.0, 197453.0, 727796.0), ('2026-12-17', 9525.0, 196985.0, 774783.0)])
        self.assertEqual(t.parse_rows(None), [])

    def test_rows_without_the_filter_fields_are_read(self):
        # the request asks only for the withheld line, so rows may come without category or type fields
        self.assertEqual(t.parse_rows([{'record_date': '2023-02-14', 'transaction_today_amt': '2402', 'transaction_mtd_amt': '125525', 'transaction_fytd_amt': '1196882'}]),
                         [('2023-02-14', 2402.0, 125525.0, 1196882.0)])


class Handler(unittest.TestCase):
    def test_reply_and_a_cut_history_is_refused(self):
        class Resp:
            def __init__(self, body):
                self.body = body

            def raise_for_status(self):
                pass

            def json(self):
                return self.body

        class Ctx:
            http = None

            async def cached(self, key, max_age, load, persist=False, stale_ok=False):
                return await load()

        calls = []

        async def fake_get(http, source, url, params=None):
            calls.append((source, url, params))
            return Resp(body)

        real = t.datahub.get
        t.datahub.get = fake_get
        try:
            body = {'data': [row('2026-12-17', '9525', '196985', '774783')], 'meta': {'total-count': 1}}
            out = asyncio.run(t.withheld(Ctx(), {}))
            self.assertEqual(out['rows'], [['2026-12-17', 9525.0, 196985.0, 774783.0]])
            self.assertEqual(out['source'], t.SOURCE)
            self.assertEqual(calls[0][0], 'treasury')
            self.assertIn('transaction_catg:eq:Taxes - Withheld Individual/FICA', calls[0][2]['filter'])
            body = {'data': [row('2026-12-17', '9525', '196985', '774783')], 'meta': {'total-count': 20000}}
            with self.assertRaises(t.EngineError):
                asyncio.run(t.withheld(Ctx(), {}))
            # an empty reply is an error inside the load, so it is never cached over the saved history
            body = {'data': [], 'meta': {'total-count': 0}}
            with self.assertRaises(t.EngineError):
                asyncio.run(t._load(Ctx()))
        finally:
            t.datahub.get = real


if __name__ == '__main__':
    unittest.main()
