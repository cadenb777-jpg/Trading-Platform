"""
The live scorecard (owner, 2026-12-31): every setup the Setups page shows is written down the first time it is shown,
with its grade and its exact trading plan, and is never changed afterwards. Each new finished bar replays that frozen
plan with the same rules the backtest uses (strategies.simulate: entry trigger, stop, target, break-even, trailing
exit, time limit, costs), so the record says what really happened after the platform showed it. This is the one
record no backtest flaw can flatter: nothing about it was known when the setup was graded.

Honest-count rules:
- A setup first seen when its trade was already on ("in trade") is kept but marked `late` and left out of the
  figures (you could not have acted on it from the start).
- Setups still forming are not recorded (they only count once the bar closes).
- A record whose signal bar is no longer in the price history is `unknown`, never guessed.
- Prices are restated when a split happened after it was shown (the plan's prices are scaled by how much the signal
  bar's close moved in the adjusted history).
Saved in ~/.trading-platform/scorecard.json (atomic writes); the newest MAX_RECORDS are kept.
"""
import time

from . import strategies as st

MAX_RECORDS = 5000
RECORDABLE = ('ready', 'waiting', 'in trade')
PLAN_KEYS = ('entry', 'trigger', 'stop', 'target', 'validDays', 'maxHold', 'exit', 'breakEvenAtR', 'trailAfterR', 'trailAtr')
PRICE_KEYS = ('trigger', 'stop', 'target')
FINAL = ('closed', 'missed', 'unknown')
#: fewer closed trades than this and a row says "too few to judge" (the same bar as a stock's own record: 20+)
MIN_JUDGE = 20


def key_of(s):
    return f"{s['horizon']}|{s['symbol']}|{s['strategy']}|{s['direction']}|{s['signalTime']}"


def new_record(s, now):
    """The frozen copy of a setup the first time it is shown (pure; tested)."""
    stats = s.get('strategyStats') or {}
    return {
        'key': key_of(s), 'shownAt': now, 'horizon': s['horizon'], 'symbol': s['symbol'], 'strategy': s['strategy'],
        'strategyName': s.get('strategyName') or s['strategy'], 'direction': s['direction'], 'tier': s.get('tier'),
        'signalTime': s['signalTime'], 'signalDate': s.get('signalDate'), 'signalClose': s['signalClose'],
        'plan': {k: s['planRaw'].get(k) for k in PLAN_KEYS}, 'expectedR': stats.get('avgR'),
        'late': s['status'] == 'in trade', 'outcome': {'state': 'waiting'},
    }


def record(book, setups, now=None):
    """Adds every graded, confirmed setup not seen before. Returns how many were added. `book` = {key: record}."""
    now = now if now is not None else time.time()
    added = 0
    for s in setups:
        if not s.get('tier') or s.get('status') not in RECORDABLE or 'planRaw' not in s or s.get('signalTime') is None:
            continue
        k = key_of(s)
        if k in book:
            continue  # never re-graded: the first showing is what counts
        book[k] = new_record(s, now)
        added += 1
    if len(book) > MAX_RECORDS:
        for k in sorted(book, key=lambda k: book[k]['shownAt'])[: len(book) - MAX_RECORDS]:
            del book[k]
    return added


def split_scale(stored_close, now_close):
    """How much the adjusted history moved the signal bar's close (a split after it was shown); 1 when it didn't."""
    if not stored_close or not now_close:
        return 1.0
    ratio = now_close / stored_close
    return ratio if ratio < 0.8 or ratio > 1.25 else 1.0


def outcome(rec, ind):
    """Where a recorded setup stands on today's bars (pure; tested): waiting / missed / open / closed / unknown."""
    bars = ind['bars']
    s = next((i for i, b in enumerate(bars) if b['time'] == rec['signalTime']), None)
    if s is None:
        return {'state': 'unknown', 'why': 'The signal bar is no longer in the price history'}
    scale = split_scale(rec['signalClose'], bars[s]['close'])
    plan = dict(rec['plan'])
    for k in PRICE_KEYS:
        if plan.get(k) is not None:
            plan[k] = plan[k] * scale
    d = rec['direction']
    last = len(bars) - 1
    t = st.simulate(ind, s, plan, d)
    if t is None:
        return {'state': 'waiting'} if last - s < plan['validDays'] else {'state': 'missed', 'why': 'The entry price was never reached in time'}
    risk = abs(t['entry'] - plan['stop'])
    filled = bars[t['fill']]['time']
    still_open = t['exit'] == last and t['reason'] == 'time' and t['bars'] < plan['maxHold']
    if still_open:
        now_r = ((bars[last]['close'] - t['entry']) * d - st.COSTS * t['entry']) / risk if risk else None
        return {'state': 'open', 'filled': filled, 'entry': t['entry'], 'r': now_r, 'bars': t['bars']}
    return {'state': 'closed', 'filled': filled, 'exitTime': bars[t['exit']]['time'], 'entry': t['entry'], 'exitPrice': t['exitPrice'],
            'r': t['r'], 'reason': t['reason'], 'bars': t['bars'], 'split': scale if scale != 1.0 else None}


def pending(book, horizon):
    """Records of a time frame that can still change (not closed, missed or unknown)."""
    return [r for r in book.values() if r['horizon'] == horizon and r['outcome']['state'] not in FINAL]


def _row(recs):
    closed = [r for r in recs if r['outcome']['state'] == 'closed']
    rs = [r['outcome']['r'] for r in closed]
    wins = [x for x in rs if x > 0]
    exp = [r['expectedR'] for r in closed if r.get('expectedR') is not None]
    return {
        'shown': len(recs), 'triggered': sum(1 for r in recs if r['outcome']['state'] in ('open', 'closed')),
        'missed': sum(1 for r in recs if r['outcome']['state'] == 'missed'), 'open': sum(1 for r in recs if r['outcome']['state'] == 'open'),
        'waiting': sum(1 for r in recs if r['outcome']['state'] == 'waiting'), 'closed': len(closed),
        'winRate': len(wins) / len(rs) if rs else None, 'avgR': sum(rs) / len(rs) if rs else None, 'totalR': sum(rs) if rs else 0.0,
        'expectedR': sum(exp) / len(exp) if exp else None, 'enough': len(closed) >= MIN_JUDGE,
    }


def summary(book, horizon=None):
    """The scorecard: by grade and by strategy, counting only setups shown before their trade began (pure; tested)."""
    recs = [r for r in book.values() if (horizon is None or r['horizon'] == horizon) and not r.get('late')]
    tiers = {t: _row([r for r in recs if r['tier'] == t]) for t in ('A', 'B', 'C')}
    by = {}
    for r in recs:
        by.setdefault((r['horizon'], r['strategy'], r['direction']), []).append(r)
    strategies = sorted(
        ({'horizon': h, 'strategy': k, 'name': rs[0]['strategyName'], 'direction': d, **_row(rs)} for (h, k, d), rs in by.items()),
        key=lambda x: (-x['closed'], -x['shown']),
    )
    first = min((r['shownAt'] for r in recs), default=None)
    return {'since': first, 'all': _row(recs), 'tiers': tiers, 'strategies': strategies, 'late': sum(1 for r in book.values() if r.get('late')), 'minJudge': MIN_JUDGE}
