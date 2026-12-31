"""The live scorecard and the account simulation, on hand-worked examples."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from engine import accountsim, scorecard  # noqa: E402
from engine import strategies as st  # noqa: E402

DAY = 86400


def bar(t, o, h, l, c):
    return {'time': t, 'open': o, 'high': h, 'low': l, 'close': c, 'volume': 1}


PLAN = {'entry': 'stop', 'trigger': 101.0, 'stop': 99.0, 'target': 104.0, 'validDays': 2, 'maxHold': 5, 'exit': None, 'breakEvenAtR': None, 'trailAfterR': None, 'trailAtr': None}


def setup(status='ready', tier='A', t=0, close=100.0):
    return {'horizon': 'swing', 'symbol': 'AAA', 'strategy': 'weekly_swing', 'strategyName': 'Pullback', 'direction': 1, 'tier': tier, 'status': status,
            'signalTime': t, 'signalDate': '2026-01-02', 'signalClose': close, 'planRaw': dict(PLAN), 'strategyStats': {'avgR': 0.3}}


class Recording(unittest.TestCase):
    def test_first_showing_is_kept_and_never_regraded(self):
        book = {}
        self.assertEqual(scorecard.record(book, [setup()], now=1), 1)
        self.assertEqual(scorecard.record(book, [setup(tier='C')], now=2), 0)  # same setup, later scan, new grade
        rec = next(iter(book.values()))
        self.assertEqual((rec['tier'], rec['shownAt'], rec['expectedR']), ('A', 1, 0.3))

    def test_forming_and_ungraded_setups_are_not_recorded(self):
        book = {}
        scorecard.record(book, [setup(status='forming'), setup(tier=None, t=5)])
        self.assertEqual(book, {})

    def test_a_setup_first_seen_in_trade_is_late(self):
        book = {}
        scorecard.record(book, [setup(status='in trade')])
        self.assertTrue(next(iter(book.values()))['late'])


class Outcome(unittest.TestCase):
    def rec(self, close=100.0):
        book = {}
        scorecard.record(book, [setup(close=close)])
        return next(iter(book.values()))

    def test_waiting_then_target(self):
        signal = [bar(0, 100, 100.5, 99.5, 100)]
        self.assertEqual(scorecard.outcome(self.rec(), {'bars': signal})['state'], 'waiting')
        bars = signal + [bar(DAY, 100, 101.5, 100, 101), bar(2 * DAY, 101, 104.5, 101, 104)]
        out = scorecard.outcome(self.rec(), {'bars': bars})
        self.assertEqual((out['state'], out['reason'], out['filled']), ('closed', 'target', DAY))
        self.assertAlmostEqual(out['r'], (3 - st.COSTS * 101) / 2)  # 1.4495 after costs

    def test_never_triggered_is_missed(self):
        bars = [bar(0, 100, 100.5, 99.5, 100), bar(DAY, 100, 100.5, 99, 100), bar(2 * DAY, 100, 100.6, 99, 100), bar(3 * DAY, 100, 100.4, 99, 100)]
        self.assertEqual(scorecard.outcome(self.rec(), {'bars': bars})['state'], 'missed')

    def test_open_trade_shows_its_r_so_far(self):
        bars = [bar(0, 100, 100.5, 99.5, 100), bar(DAY, 100, 101.5, 100, 102)]
        out = scorecard.outcome(self.rec(), {'bars': bars})
        self.assertEqual(out['state'], 'open')
        self.assertAlmostEqual(out['r'], (1 - st.COSTS * 101) / 2)

    def test_a_split_after_showing_restates_the_plan(self):
        # shown at 400 before a 4-for-1 split; the adjusted history now has the signal bar at 100
        rec = self.rec(close=400.0)
        rec['plan'] = {**rec['plan'], 'trigger': 404.0, 'stop': 396.0, 'target': 416.0}
        bars = [bar(0, 100, 100.5, 99.5, 100), bar(DAY, 100, 101.5, 100, 101), bar(2 * DAY, 101, 104.5, 101, 104)]
        out = scorecard.outcome(rec, {'bars': bars})
        self.assertEqual((out['state'], out['reason'], out['split']), ('closed', 'target', 0.25))

    def test_signal_bar_gone_is_unknown(self):
        self.assertEqual(scorecard.outcome(self.rec(), {'bars': [bar(5 * DAY, 1, 1, 1, 1)]})['state'], 'unknown')


class Summary(unittest.TestCase):
    def test_counts_by_grade_and_leaves_late_ones_out(self):
        book = {}
        scorecard.record(book, [setup(t=0), setup(t=1), setup(t=2, tier='B'), setup(t=3, status='in trade')])
        recs = list(book.values())
        recs[0]['outcome'] = {'state': 'closed', 'r': 1.5}
        recs[1]['outcome'] = {'state': 'closed', 'r': -1.0}
        recs[2]['outcome'] = {'state': 'missed'}
        recs[3]['outcome'] = {'state': 'closed', 'r': 5.0}  # late: not counted
        out = scorecard.summary(book)
        a = out['tiers']['A']
        self.assertEqual((a['shown'], a['closed'], a['winRate'], a['totalR']), (2, 2, 0.5, 0.5))
        self.assertAlmostEqual(a['avgR'], 0.25)
        self.assertFalse(a['enough'])
        self.assertEqual(out['tiers']['B']['missed'], 1)
        self.assertEqual(out['late'], 1)
        self.assertEqual(out['all']['closed'], 2)


def trade(fill, exit_, r, risk=0.01, sym='AAA'):
    return {'fillTime': fill * DAY, 'exitTime': exit_ * DAY, 'r': r, 'ret': r * risk, 'symbol': sym}


class Account(unittest.TestCase):
    def test_risk_per_share_comes_from_the_trade(self):
        self.assertAlmostEqual(accountsim.risk_fraction({'r': 2, 'ret': 0.02}), 0.01)
        self.assertIsNone(accountsim.risk_fraction({'r': 0, 'ret': 0.0}))

    def test_two_trades_in_a_row(self):
        # 1% of 10,000 = 100 risked, +2R = +200; then 1% of 10,200 = 102 risked, -1R = -102
        out = accountsim.simulate_account([trade(0, 5, 2, risk=0.05), trade(6, 9, -1, risk=0.05)], 10000, 0.01, 5)  # 5% stops: $2,000 of stock, under the 25% cap
        self.assertAlmostEqual(out['end'], 10098)
        self.assertEqual(out['taken'], 2)
        self.assertAlmostEqual(out['maxDrawdown'], 10098 / 10200 - 1)
        self.assertEqual(out['worstStreak'], 1)

    def test_a_full_account_skips_trades(self):
        out = accountsim.simulate_account([trade(0, 10, 1, sym='A'), trade(1, 10, 1, sym='B'), trade(2, 10, 1, sym='C')], 10000, 0.01, 2)
        self.assertEqual((out['taken'], out['skipped']['full']), (2, 1))

    def test_one_position_is_capped(self):
        # a 0.1% stop would need $100,000 of stock for $100 of risk: capped at 25% of the account, so only $2.50 risked
        out = accountsim.simulate_account([trade(0, 2, 1, risk=0.001)], 10000, 0.01, 5)
        self.assertAlmostEqual(out['end'], 10002.5)

    def test_no_margin(self):
        trades = [trade(0, 10, 1, risk=0.02, sym=s) for s in 'ABCDEF']  # each needs $5,000 for $100 of risk... capped at $2,500
        out = accountsim.simulate_account(trades, 10000, 0.01, 10)
        self.assertEqual((out['taken'], out['skipped']['cash']), (4, 2))

    def test_holding_qqq_over_the_same_dates(self):
        closes = [[0, 100.0], [DAY, 90.0], [2 * DAY, 110.0]]
        q = accountsim.hold(closes, 0, 2 * DAY, 10000)
        self.assertAlmostEqual(q['end'], 11000)
        self.assertAlmostEqual(q['maxDrawdown'], -0.1)

    def test_stress_repeats_with_its_seed(self):
        trades = [trade(m * 30 + 1, m * 30 + 5, 1 if m % 3 else -1, sym=f'S{m}') for m in range(12)]
        a = accountsim.stress(trades, 10000, 0.01, 5, runs=50)
        b = accountsim.stress(trades, 10000, 0.01, 5, runs=50)
        self.assertEqual(a, b)
        self.assertLessEqual(a['totalLow'], a['totalMid'])
        self.assertLessEqual(a['totalMid'], a['totalHigh'])


if __name__ == '__main__':
    unittest.main()
