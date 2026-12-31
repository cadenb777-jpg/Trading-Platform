"""
"What would this have done to my account?" (owner, 2026-12-31). The Setups records judge each trade on its own; real
money is one account where trades overlap and fall together on a bad day. This replays a strategy's backtest trades
in date order through one account of your size:

- each trade risks `risk_pct` of the account at the time it starts (its stop distance sets the position size), capped
  at `max_position` of the account in one stock and by the cash left (no margin);
- at most `max_open` trades at once; a trade that doesn't fit is skipped and counted (never squeezed in);
- the result of a trade is its backtest R (after costs) times the dollars risked;
- the comparison is simply holding QQQ over the same dates (price only: dividends would add about 0.5-0.7% a year);
- open trades are valued at every bar's close (each trade's `marks`), so the largest fall counts losses on open trades
  and gains given back before an exit, the same way QQQ's fall counts every daily close.

Risk per share comes from the trade itself: ret / r = (entry - stop) / entry exactly (strategies.simulate), so no
assumption is needed. The stress test reshuffles whole calendar months of trades (keeping the trades that happened
together, together) 300 times with a fixed seed, so it repeats. Open trades are valued at every close in each
reshuffle too, which is what makes it take a few seconds (it runs in its own worker process).
"""
import heapq
import random
from operator import itemgetter

DAY = 86400
YEAR = 365.25 * DAY


def risk_fraction(trade):
    """(entry - stop) / entry from a backtest trade's percent result and R result; None when R is 0."""
    r, ret = trade['r'], trade['ret']
    if not r:
        return None
    f = ret / r
    return f if 0 < f < 1 else None


def simulate_account(trades, start=10000.0, risk_pct=0.005, max_open=5, max_position=0.25):
    """trades = [{'fillTime', 'exitTime', 'r', 'ret', 'symbol', 'marks'}]; marks = [[time, open R at that close], ...]
    before the exit (missing = valued only when it closes). Pure; tested."""
    items = sorted(((t['fillTime'], t['exitTime'], t, 0) for t in trades if t.get('fillTime') is not None and t.get('exitTime') is not None),
                   key=lambda x: (x[0], x[2]['symbol']))
    return _simulate(items, start, risk_pct, max_open, max_position, _fractions([x[2] for x in items]))


def _fractions(trades):
    """Each trade's risk per share as a share of its price, by id; a trade without one gets the median of the others."""
    got = {id(t): risk_fraction(t) for t in trades}
    known = sorted(f for f in got.values() if f)
    fallback = known[len(known) // 2] if known else 0.05
    return {k: f or fallback for k, f in got.items()}


def _simulate(items, start, risk_pct, max_open, max_position, fracs):
    """items = [(fill time, exit time, trade, shift)] in fill order; `shift` moves the trade's marks with it (the stress
    test); fracs = _fractions(trades)."""
    equity, cash_out = float(start), 0.0
    open_ = []  # (exitTime, risk dollars, r, notional, symbol)
    first = items[0][0] if items else None
    curve = [(first, equity)] if items else []  # realized equity at each exit
    held = []  # (risk dollars, item) of every trade taken, for the marked-to-market curve
    taken, skipped = 0, {'full': 0, 'cash': 0}
    results, invested_time = [], 0.0

    def close_until(t):
        nonlocal equity, cash_out
        while open_ and open_[0][0] <= t:
            ex, risk_d, r, notional, _ = heapq.heappop(open_)
            equity += r * risk_d
            cash_out -= notional
            results.append(r)
            curve.append((ex, equity))

    for item in items:
        fill, exit_, t, _ = item
        close_until(fill)
        if equity <= 0:
            break
        if len(open_) >= max_open:
            skipped['full'] += 1
            continue
        f = fracs[id(t)]
        risk_d = equity * risk_pct
        notional = risk_d / f
        cap = max_position * equity
        if notional > cap:
            notional, risk_d = cap, cap * f
        if cash_out + notional > equity:
            skipped['cash'] += 1
            continue
        cash_out += notional
        invested_time += notional / equity * (exit_ - fill)
        heapq.heappush(open_, (exit_, risk_d, t['r'], notional, t['symbol']))
        held.append((risk_d, item))
        taken += 1
    close_until(float('inf'))
    span = (curve[-1][0] - curve[0][0]) if len(curve) > 1 else 0
    marked = marked_curve(start, first, held) if items else []
    return {
        'start': start, 'end': equity, 'total': equity / start - 1, 'yearly': yearly(equity / start - 1, span),
        'maxDrawdown': drawdown([v for _, v in marked]), 'taken': taken, 'skipped': skipped,
        'worstStreak': worst_streak(results), 'winRate': sum(1 for r in results if r > 0) / len(results) if results else None,
        'exposure': invested_time / span if span else None,
        'from': curve[0][0] if curve else None, 'to': curve[-1][0] if curve else None,
        'curve': thin(marked, 400),
    }


def marked_curve(start, first, held):
    """The account valued at every close: money from finished trades plus each open trade's mark x its dollars at risk."""
    events = []  # (time, trade number, dollars, finished?)
    for n, (risk_d, (fill, exit_, t, shift)) in enumerate(held):
        for when, r in t.get('marks') or ():
            when += shift
            if fill <= when < exit_:
                events.append((when, n, r * risk_d, False))
        events.append((exit_, n, t['r'] * risk_d, True))
    events.sort(key=itemgetter(0))  # by time only: everything at one time is applied before the account is valued
    realized, open_total, now = float(start), 0.0, {}
    out = [(first, realized)]
    prev = None
    for when, n, dollars, finished in events:
        if prev is not None and when != prev:
            out.append((prev, realized + open_total))
        prev = when
        open_total -= now.pop(n, 0.0)
        if finished:
            realized += dollars
        else:
            now[n] = dollars
            open_total += dollars
        if not now:
            open_total = 0.0  # no rounding drift between trades
    if prev is not None:
        out.append((prev, realized + open_total))
    return out


def yearly(total, seconds):
    if seconds < YEAR or total <= -1:
        return None
    return (1 + total) ** (YEAR / seconds) - 1


def drawdown(values):
    high, worst = 0.0, 0.0
    for v in values:
        high = max(high, v)
        if high > 0:
            worst = min(worst, v / high - 1)
    return worst


def worst_streak(results):
    worst = run = 0
    for r in results:
        run = run + 1 if r <= 0 else 0
        worst = max(worst, run)
    return worst


def thin(curve, n):
    if len(curve) <= n:
        return [[t, round(v, 2)] for t, v in curve]
    step = len(curve) / n
    picked = [curve[int(i * step)] for i in range(n)] + [curve[-1]]
    return [[t, round(v, 2)] for t, v in picked]


def hold(closes, t0, t1, start):
    """Holding QQQ from t0 to t1 (closes [[time, close]]): its end value, yearly rate and largest fall."""
    span = [c for c in closes if t0 - 5 * DAY <= c[0] <= t1]
    if len(span) < 2:
        return None
    first = span[0][1]
    values = [start * c / first for _, c in span]
    return {'end': values[-1], 'total': values[-1] / start - 1, 'yearly': yearly(values[-1] / start - 1, span[-1][0] - span[0][0]), 'maxDrawdown': drawdown(values),
            'curve': thin([(t, v) for (t, _), v in zip(span, values)], 400)}


def stress(trades, start, risk_pct, max_open, max_position=0.25, runs=300, seed=11):
    """Reshuffled histories: whole calendar months drawn with replacement (same trades stay together)."""
    months = {}
    for t in sorted((t for t in trades if t.get('fillTime') is not None and t.get('exitTime') is not None), key=lambda t: (t['fillTime'], t['symbol'])):
        months.setdefault(int(t['fillTime'] // (30 * DAY)), []).append(t)
    keys = sorted(months)
    fracs = _fractions([t for ts in months.values() for t in ts])
    if len(keys) < 6:
        return None
    rng = random.Random(seed)
    finals, falls = [], []
    for _ in range(runs):
        path = []
        for i in range(len(keys)):
            k = rng.choice(keys)
            shift = (i - (k - keys[0])) * 30 * DAY
            path += [(t['fillTime'] + shift, t['exitTime'] + shift, t, shift) for t in months[k]]  # slots in order: stays sorted
        r = _simulate(path, start, risk_pct, max_open, max_position, fracs)
        finals.append(r['total'])
        falls.append(r['maxDrawdown'])
    finals.sort()
    falls.sort()
    pick = lambda xs, q: xs[min(len(xs) - 1, int(q * len(xs)))]
    return {'runs': runs, 'totalLow': pick(finals, 0.05), 'totalMid': pick(finals, 0.5), 'totalHigh': pick(finals, 0.95),
            'worstFall': pick(falls, 0.05), 'typicalFall': pick(falls, 0.5), 'lossChance': sum(1 for x in finals if x < 0) / runs}
