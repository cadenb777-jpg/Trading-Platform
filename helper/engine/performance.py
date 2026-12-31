"""
How your invested holdings have done (owner, 2026-12-30: "time/money-weighted returns, attribution, drawdown ...
never let the LLM invent numbers"). Pure maths first, then one request.

What it can know: every account's `seen` log (the share count of each symbol each time it changed, kept by
store.track_holdings) and daily closes (invest.closes, about 13 months) plus Yahoo dividends. From those it rebuilds the
daily value of the holdings. A change in shares counts as money put in or taken out at that day's close (a buy or sell
at the close); cash and the timing inside a day are not known, so cash is left out and the reply says so. Every figure
comes from these numbers: nothing is estimated by a model.

- Time-weighted return (TWR; CFA Institute GIPS): each day r = (V_t + D_t - F_t) / V_(t-1) - 1, chained; V = value at
  the close, D = dividends paid that day, F = money in (+) or out (-) at the close. It measures the investments,
  not the timing of your deposits.
- Money-weighted return (MWR): the yearly rate that makes the dated money in and out plus today's value net to zero
  (XIRR; Newton steps with a bisection fallback). It measures what your own money earned, timing included.
- Contribution: each holding's dollar gain (price change on the shares held each day, plus its dividends); they add
  up exactly to the total gain.
- Drawdown: the largest fall of the TWR growth line from its own high.
"""
import asyncio
import datetime as dt
import math

from . import datahub, store
from .core import EngineError, handler

MIN_DAYS = 5
YEAR_DAYS = 365  # the same day count as spreadsheet XIRR, so results can be checked there


# ---------------------------------------------------------------- pure maths

def twr(values, flows, dividends=None):
    """Chained daily time-weighted return over aligned lists (value at each close, money in (+) / out (-) at that close,
    dividends paid that day). A day only counts once the value before it is above zero. Returns (total, growth line)."""
    n = len(values)
    if len(flows) != n or (dividends is not None and len(dividends) != n):
        raise ValueError('values, flows and dividends must line up')
    divs = dividends or [0.0] * n
    growth, line = 1.0, []
    for i in range(n):
        prev = values[i - 1] if i else 0.0
        if prev > 0:
            growth *= (values[i] + divs[i] - flows[i]) / prev
        line.append(growth)
    return growth - 1, line


def xirr(cashflows, guess=0.1):
    """Yearly rate r with sum(cf / (1 + r) ** (days / 365.25)) = 0, cashflows = [(date, amount)] from the investor's
    side (money put in negative, money taken out and today's value positive). None when it has no answer."""
    flows = sorted((d, float(a)) for d, a in cashflows if a)
    if len(flows) < 2 or not (any(a < 0 for _, a in flows) and any(a > 0 for _, a in flows)):
        return None
    t0 = flows[0][0]
    years = [((d - t0).days) / YEAR_DAYS for d, _ in flows]
    amounts = [a for _, a in flows]

    def npv(r):
        return sum(a / (1 + r) ** y for a, y in zip(amounts, years))

    def slope(r):
        return sum(-y * a / (1 + r) ** (y + 1) for a, y in zip(amounts, years))

    r = guess
    for _ in range(50):
        f, d = npv(r), slope(r)
        if d == 0:
            break
        step = r - f / d
        if not math.isfinite(step) or step <= -0.9999:
            break
        if abs(step - r) < 1e-12:
            return step
        r = step
    lo, hi = -0.9999, 10.0
    f_lo, f_hi = npv(lo), npv(hi)
    if f_lo * f_hi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        f_mid = npv(mid)
        if abs(f_mid) < 1e-9 or hi - lo < 1e-12:
            return mid
        if f_lo * f_mid < 0:
            hi, f_hi = mid, f_mid
        else:
            lo, f_lo = mid, f_mid
    return (lo + hi) / 2


def annualise(total, days):
    """A total return over `days` calendar days as a yearly rate; None under a year (not annualised)."""
    if total is None or days < 365 or total <= -1:
        return None
    return (1 + total) ** (YEAR_DAYS / days) - 1


def max_drawdown(line):
    """Largest fall from a high, as a negative fraction (0 when it never fell)."""
    high, worst = -math.inf, 0.0
    for g in line:
        high = max(high, g)
        if high > 0:
            worst = min(worst, g / high - 1)
    return worst


def shares_on(log, day):
    """Shares held at the close of `day` from a seen log [{date, shares}] (step function; 0 before the first entry)."""
    held = 0.0
    for e in sorted(log, key=lambda e: e['date']):
        if e['date'] <= day:
            held = float(e['shares'])
        else:
            break
    return held


def split_adjusted(log, splits):
    """The seen log restated in today's shares: an entry before a split is multiplied by every split after it (Schwab's
    closes and Yahoo's dividends are both per today's share). splits {date: new shares per old share}."""
    out = []
    for e in log:
        day = dt.date.fromisoformat(e['date'])
        factor = 1.0
        for when, ratio in (splits or {}).items():
            if ratio and when > day:
                factor *= ratio
        out.append({'date': e['date'], 'shares': float(e['shares']) * factor})
    return out


def rebuild(logs, closes, dividends, days):
    """Daily value, money in/out, dividends and per-symbol gains from the seen logs.
    logs {symbol: [{date, shares}]}, closes {symbol: {day: close}}, dividends {symbol: {day: cash per share}},
    days = sorted ISO days to use. A symbol without a close on a day keeps its last close (none yet = not counted)."""
    symbols = sorted(logs)
    last = {s: None for s in symbols}
    prev_shares = {s: 0.0 for s in symbols}
    values, flows, divs = [], [], []
    gain = {s: 0.0 for s in symbols}
    missing = set()
    for i, day in enumerate(days):
        v = f = d = 0.0
        for s in symbols:
            price = closes.get(s, {}).get(day)
            had = last[s]
            if price is not None:
                last[s] = price
            p = last[s]
            held = shares_on(logs[s], day)
            if p is None:
                if held:
                    missing.add(s)
                prev_shares[s] = held
                continue
            if i and had is not None:
                gain[s] += prev_shares[s] * (p - had)
            # first price for shares already held (closes start later than the log): those shares come in at this
            # close as money in, never as a gain
            change = held - (prev_shares[s] if had is not None else 0.0)
            f += change * p
            cash = dividends.get(s, {}).get(day, 0.0) * prev_shares[s]
            d += cash
            gain[s] += cash
            v += held * p
            prev_shares[s] = held
        values.append(v)
        flows.append(f if i else 0.0)
        divs.append(d if i else 0.0)
    return {'values': values, 'flows': flows, 'dividends': divs, 'gain': gain, 'missing': sorted(missing)}


def summarise(days, built, bench_closes=None, bench_divs=None):
    """The reply's figures from rebuild() (pure; tested)."""
    values, flows, divs = built['values'], built['flows'], built['dividends']
    start = next((i for i, v in enumerate(values) if v > 0), None)
    if start is None or len(days) - start < MIN_DAYS:
        return None
    days, values, flows, divs = days[start:], values[start:], flows[start:], divs[start:]
    flows[0] = 0.0
    divs[0] = 0.0
    total, line = twr(values, flows, divs)
    d0, d1 = dt.date.fromisoformat(days[0]), dt.date.fromisoformat(days[-1])
    span = (d1 - d0).days
    # money-weighted: starting value as money in, every flow, dividends as money out, today's value out
    cash = [(d0, -values[0])] + [(dt.date.fromisoformat(dy), -fl + dv) for dy, fl, dv in zip(days[1:], flows[1:], divs[1:]) if fl or dv] + [(d1, values[-1])]
    mwr = xirr(cash)
    gains = built['gain']
    total_gain = sum(gains.values())
    contrib = sorted(({'symbol': s, 'gain': round(g, 2), 'share': (g / total_gain) if total_gain else None} for s, g in gains.items() if g), key=lambda x: -abs(x['gain']))
    out = {
        'from': days[0], 'to': days[-1], 'days': span,
        'twr': total, 'twrYearly': annualise(total, span),
        'mwr': mwr if span >= 365 else ((1 + mwr) ** (span / YEAR_DAYS) - 1 if mwr is not None else None),
        'mwrIsYearly': span >= 365,
        'maxDrawdown': max_drawdown(line),
        'startValue': round(values[0], 2), 'endValue': round(values[-1], 2),
        'moneyIn': round(sum(f for f in flows if f > 0), 2), 'moneyOut': round(-sum(f for f in flows if f < 0), 2),
        'dividends': round(sum(divs), 2), 'gain': round(total_gain, 2),
        'contributions': contrib,
        'line': [[dy, round(g, 6)] for dy, g in zip(days, line)],
    }
    if bench_closes:
        bvals = []
        lastp = None
        for dy in days:
            lastp = bench_closes.get(dy, lastp)
            bvals.append(lastp or 0.0)
        bdivs = [(bench_divs or {}).get(dy, 0.0) if i else 0.0 for i, dy in enumerate(days)]
        if all(v > 0 for v in bvals):
            btotal, bline = twr(bvals, [0.0] * len(days), bdivs)
            out['benchmark'] = {'symbol': 'SPY', 'twr': btotal, 'twrYearly': annualise(btotal, span), 'line': [[dy, round(g, 6)] for dy, g in zip(days, bline)]}
    return out


# ---------------------------------------------------------------- the request

def _day(ts):
    return datahub.ny_date(ts).isoformat()


def logs_of(portfolios):
    """{symbol: [{date, shares}]} summed over the given saved portfolios (shares-mode securities only)."""
    per = {}
    for p in portfolios:
        for x in p.get('holdings') or []:
            sym = str(x.get('symbol') or '').strip().upper()
            if not sym or x.get('kind') in ('cash', 'alt') or not x.get('seen'):
                continue
            per.setdefault(sym, []).append(x['seen'])
    out = {}
    for sym, logs in per.items():
        dates = sorted({e['date'] for log in logs for e in log})
        out[sym] = [{'date': d, 'shares': sum(shares_on(log, d) for log in logs)} for d in dates]
    return out


def own_accounts():
    """The owner's own account portfolios as (id, name): marked as theirs, or synced from a broker (unset 'mine'),
    in shares mode. The same rule as the browser's myPortfolios (src/portfolio/account.ts)."""
    out = []
    for p in store.list_docs('portfolios'):
        mine = p.get('mine') if p.get('mine') is not None else bool(p.get('webullAccount'))
        if mine and (p.get('mode') or 'weight') != 'weight':
            out.append((str(p['id']), str(p.get('name') or '')))
    return out


@handler('performance.account')
async def account(ctx, msg):
    from . import invest  # loaded with the engine
    ids = [str(i) for i in (msg.get('portfolios') or []) if i]
    if not ids or len(ids) > 20:
        raise EngineError('Give 1 to 20 of your account portfolios')
    docs = [store.get_doc('portfolios', i) for i in ids]
    logs = logs_of([d for d in docs if d])
    if not logs:
        return {'empty': True, 'why': 'No holdings history yet: it builds up from the first day the platform saw your accounts.'}
    symbols = sorted(logs)
    every = [*symbols, 'SPY']
    rows = await asyncio.gather(*(invest.closes(ctx, s) for s in every), return_exceptions=True)
    divs = await asyncio.gather(*(ctx.dividends(s) for s in every), return_exceptions=True)
    splits = await asyncio.gather(*(ctx.splits(s) for s in symbols), return_exceptions=True)
    closes, dividends, failed = {}, {}, []
    for s, r, dv in zip(every, rows, divs):
        if isinstance(r, Exception) or not r:
            failed.append(s)
            continue
        closes[s] = {_day(t): c for t, c in r}
        if isinstance(dv, dict):
            dividends[s] = {d.isoformat(): float(a) for d, a in dv.items()}
    for s, sp in zip(symbols, splits):
        if isinstance(sp, dict) and sp:
            logs[s] = split_adjusted(logs[s], sp)
    first = min(e['date'] for log in logs.values() for e in log)
    days = sorted({d for s in symbols for d in closes.get(s, {}) if d >= first})
    built = rebuild(logs, {s: closes.get(s, {}) for s in symbols}, dividends, days)
    result = summarise(days, built, closes.get('SPY'), dividends.get('SPY'))
    if result is None:
        return {'empty': True, 'why': f'Only a few days of holdings history so far (since {first}); figures appear after {MIN_DAYS} trading days.'}
    result['note'] = 'Invested holdings only (cash left out). A change in shares counts as money in or out at that day\u2019s close.'
    result['sources'] = ['Schwab daily closes', 'Yahoo dividends', 'your holdings history (seen log)']
    result['unpriced'] = [s for s in failed if s != 'SPY'] + built['missing']
    return result
