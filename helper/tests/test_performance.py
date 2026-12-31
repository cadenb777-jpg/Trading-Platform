"""Time- and money-weighted returns, contributions and drawdown, on hand-worked examples."""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from engine import performance as p  # noqa: E402

D = dt.date


class TimeWeighted(unittest.TestCase):
    def test_a_deposit_does_not_count_as_return(self):
        # day 1 +10%; day 2 the price falls 5% and 50 is put in at the close: (154.5 - 50) / 110 = 0.95
        total, line = p.twr([100, 110, 154.5], [0, 0, 50])
        self.assertAlmostEqual(total, 1.10 * 0.95 - 1)  # 4.5%
        self.assertEqual([round(x, 6) for x in line], [1.0, 1.1, 1.045])

    def test_dividends_count_as_return(self):
        total, _ = p.twr([100, 110], [0, 0], [0, 1])
        self.assertAlmostEqual(total, 0.11)

    def test_days_before_there_is_any_value_are_skipped(self):
        total, _ = p.twr([0, 0, 100, 120], [0, 0, 100, 0])
        self.assertAlmostEqual(total, 0.2)

    def test_lists_must_line_up(self):
        with self.assertRaises(ValueError):
            p.twr([1, 2], [0])


class MoneyWeighted(unittest.TestCase):
    def test_matches_the_spreadsheet_example(self):
        # Microsoft's XIRR documentation example: 0.373362535 (37.34%)
        r = p.xirr([(D(2008, 1, 1), -10000), (D(2008, 3, 1), 2750), (D(2008, 10, 30), 4250), (D(2009, 2, 15), 3250), (D(2009, 4, 1), 2750)])
        self.assertAlmostEqual(r, 0.373362535, places=7)

    def test_one_year_ten_percent(self):
        self.assertAlmostEqual(p.xirr([(D(2025, 1, 1), -1000), (D(2026, 1, 1), 1100)]), 0.10, places=9)

    def test_no_answer_without_money_both_ways(self):
        self.assertIsNone(p.xirr([(D(2025, 1, 1), -1000), (D(2026, 1, 1), -5)]))
        self.assertIsNone(p.xirr([(D(2025, 1, 1), -1000)]))


class Helpers(unittest.TestCase):
    def test_annualise_only_a_year_or_more(self):
        self.assertIsNone(p.annualise(0.05, 200))
        self.assertAlmostEqual(p.annualise(0.21, 730), 0.1, places=3)

    def test_max_drawdown(self):
        self.assertAlmostEqual(p.max_drawdown([1, 1.2, 0.9, 1.3]), 0.9 / 1.2 - 1)
        self.assertEqual(p.max_drawdown([1, 1.1, 1.2]), 0.0)

    def test_shares_on_a_day(self):
        log = [{'date': '2025-01-02', 'shares': 10}, {'date': '2025-01-04', 'shares': 15}]
        self.assertEqual(p.shares_on(log, '2025-01-01'), 0)
        self.assertEqual(p.shares_on(log, '2025-01-03'), 10)
        self.assertEqual(p.shares_on(log, '2025-01-06'), 15)

    def test_split_restates_earlier_entries_in_todays_shares(self):
        log = [{'date': '2024-01-02', 'shares': 10}, {'date': '2024-07-01', 'shares': 40}]
        out = p.split_adjusted(log, {D(2024, 6, 10): 4.0})
        self.assertEqual([e['shares'] for e in out], [40.0, 40.0])  # no fake deposit on the split day

    def test_two_accounts_holding_the_same_stock_add_up(self):
        a = {'holdings': [{'symbol': 'aapl', 'seen': [{'date': '2025-01-02', 'shares': 5}]}]}
        b = {'holdings': [{'symbol': 'AAPL', 'seen': [{'date': '2025-01-03', 'shares': 2}]}, {'symbol': 'CASH', 'kind': 'cash', 'seen': [{'date': '2025-01-01', 'shares': 1}]}]}
        self.assertEqual(p.logs_of([a, b]), {'AAPL': [{'date': '2025-01-02', 'shares': 5.0}, {'date': '2025-01-03', 'shares': 7.0}]})


class Rebuild(unittest.TestCase):
    days = ['2025-01-02', '2025-01-03', '2025-01-06']
    logs = {'A': [{'date': '2025-01-02', 'shares': 10}, {'date': '2025-01-04', 'shares': 15}]}
    closes = {'A': {'2025-01-02': 10.0, '2025-01-03': 11.0, '2025-01-06': 10.45}}

    def test_values_flows_and_gain(self):
        b = p.rebuild(self.logs, self.closes, {}, self.days)
        self.assertEqual([round(v, 2) for v in b['values']], [100.0, 110.0, 156.75])
        self.assertEqual([round(f, 2) for f in b['flows']], [0.0, 0.0, 52.25])  # 5 more shares at 10.45
        self.assertAlmostEqual(b['gain']['A'], 10 * 1 + 10 * -0.55)  # 4.50

    def test_summary_with_a_dividend_and_the_benchmark(self):
        b = p.rebuild(self.logs, self.closes, {'A': {'2025-01-03': 0.1}}, self.days)
        bench = {'2025-01-02': 500.0, '2025-01-03': 505.0, '2025-01-06': 510.0}
        self.assertIsNone(p.summarise(list(self.days), b, bench, {}))  # 3 days is too few to report
        old = p.MIN_DAYS
        p.MIN_DAYS = 3
        try:
            out = p.summarise(list(self.days), b, bench, {})
        finally:
            p.MIN_DAYS = old
        self.assertAlmostEqual(out['twr'], 1.11 * 0.95 - 1)  # dividend 1.00 on day 2
        self.assertAlmostEqual(out['gain'], 5.5)
        self.assertAlmostEqual(sum(c['gain'] for c in out['contributions']), out['gain'])
        self.assertEqual(out['moneyIn'], 52.25)
        self.assertEqual(out['dividends'], 1.0)
        self.assertAlmostEqual(out['benchmark']['twr'], 0.02)
        self.assertIsNone(out['twrYearly'])  # under a year: not annualised
        self.assertFalse(out['mwrIsYearly'])

    def test_a_holding_priced_only_later_comes_in_as_money_not_gain(self):
        logs = {'A': [{'date': '2025-01-02', 'shares': 10}], 'B': [{'date': '2025-01-02', 'shares': 4}]}
        closes = {'A': {'2025-01-02': 10.0, '2025-01-03': 10.0, '2025-01-06': 10.0}, 'B': {'2025-01-06': 50.0}}
        b = p.rebuild(logs, closes, {}, self.days)
        self.assertEqual(b['flows'], [0.0, 0.0, 200.0])  # B's 4 shares at 50 counted as money in
        self.assertEqual(b['gain']['B'], 0.0)
        total, _ = p.twr(b['values'], b['flows'])
        self.assertAlmostEqual(total, 0.0)  # nothing moved, so no return

    def test_nothing_to_report_without_value(self):
        b = p.rebuild({'A': [{'date': '2026-01-01', 'shares': 1}]}, self.closes, {}, self.days)
        self.assertIsNone(p.summarise(self.days, b))


if __name__ == '__main__':
    unittest.main()
