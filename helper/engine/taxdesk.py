"""
Taxes withheld from pay, day by day (Macro → Jobs market).

The Treasury's Daily Treasury Statement lists, for each business day, the income and payroll (FICA) taxes employers
withheld from pay and paid in ("Taxes - Withheld Individual/FICA", deposits into the Treasury General Account): a near
real-time reading of total pay, out the next business day, weeks before the jobs report. Macro desks compare sums over
the last 20 and 60 business days with the same days a year earlier; the maths is in the browser (src/macro/withheld.ts,
pure and tested). Tax-law changes move it too, which the page says.

Source: U.S. Treasury Fiscal Data, DTS table II (deposits_withdrawals_operating_cash), free, no key. This table's
format starts 2023-02-14 (older days are in the earlier DTS format and are not read). Figures are $ millions.

Request (read-only): macro.withheld {} -> {rows: [[date, today, monthToDate, fiscalYearToDate], ...] oldest first,
source: {name, url}}.
"""
from . import datahub
from .core import EngineError, handler

URL = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/deposits_withdrawals_operating_cash'
CATEGORY = 'Taxes - Withheld Individual/FICA'
FRESH_SECONDS = 6 * 3600
SOURCE = {'name': 'U.S. Treasury, Daily Treasury Statement (Fiscal Data): Taxes - Withheld Individual/FICA',
          'url': 'https://fiscaldata.treasury.gov/datasets/daily-treasury-statement/deposits-and-withdrawals-of-operating-cash'}


def _num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if x == x and x not in (float('inf'), float('-inf')) else None


def parse_rows(data):
    """[(date, today, mtd, fytd)] oldest first: Treasury General Account deposits of the withheld-taxes line only,
    one row per date (a repeated date keeps its first row), rows with any figure missing left out."""
    out = {}
    for r in data or []:
        if r.get('transaction_catg') not in (None, CATEGORY) or r.get('transaction_type') not in (None, 'Deposits'):
            continue
        if r.get('account_type') not in (None, 'Treasury General Account (TGA)'):
            continue
        d = r.get('record_date')
        vals = [_num(r.get(k)) for k in ('transaction_today_amt', 'transaction_mtd_amt', 'transaction_fytd_amt')]
        if not d or any(v is None for v in vals) or d in out:
            continue
        out[d] = (d, *vals)
    return [out[d] for d in sorted(out)]


async def _load(ctx):
    params = {
        'filter': f'transaction_catg:eq:{CATEGORY},transaction_type:eq:Deposits',
        'sort': 'record_date', 'page[size]': '10000',
        'fields': 'record_date,account_type,transaction_catg,transaction_type,transaction_today_amt,transaction_mtd_amt,transaction_fytd_amt',
    }
    r = await datahub.get(ctx.http, 'treasury', URL, params=params)
    r.raise_for_status()
    body = r.json()
    rows = parse_rows(body.get('data'))
    total = (body.get('meta') or {}).get('total-count')
    if isinstance(total, int) and total > len(body.get('data') or []):
        # one page holds 10,000 days (about 40 years); say so rather than show a cut history
        raise EngineError('The Daily Treasury Statement sent more days than one page holds.')
    if not rows:
        # raised here, inside the load, so an empty reply never replaces the saved history
        raise EngineError('The Daily Treasury Statement sent no withheld-tax days.')
    return [list(x) for x in rows]


@handler('macro.withheld')
async def withheld(ctx, msg):
    rows = await ctx.cached(('treasury', 'dts-withheld'), FRESH_SECONDS, lambda: _load(ctx), persist=True, stale_ok=True)
    return {'rows': rows, 'source': SOURCE}
