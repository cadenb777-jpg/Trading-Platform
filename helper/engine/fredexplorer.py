"""
FRED explorer (helper 106, Markets > Economic data): search, browse and describe any of FRED's series.

FRED (the St. Louis Fed's free data service) holds 800,000+ series. Its search, category and series-details answers
come only from its API, which needs the owner's free FRED key (Settings > Data connections > FRED). Without a key the
page searches its own list of popular series and still charts any series by id through macro.series (the CSV
download needs no key). Read-only: GET requests to api.stlouisfed.org only, the key sent only there.
"""
import datetime as dt
import re

from . import datahub
from .core import EngineError, handler

API = 'https://api.stlouisfed.org/fred/'
SEARCH_SECONDS = 24 * 3600
CATEGORY_SECONDS = 7 * 24 * 3600
INFO_SECONDS = 6 * 3600
ID_RE = re.compile(r'^[A-Z0-9_.]{1,40}$')
NO_KEY = 'Searching all of FRED needs your free FRED key (Settings > Data connections > FRED).'


def _key():
    from . import settings
    return settings.get('fred_key')


def clean_id(value):
    """A FRED series id in capitals, or EngineError (it goes into a URL and a cache key)."""
    sid = str(value or '').strip().upper()
    if not ID_RE.match(sid):
        raise EngineError('Bad series id')
    return sid


def clean_text(value, limit=120):
    text = ' '.join(str(value or '').split())[:limit]
    if not text:
        raise EngineError('Type something to search for')
    return text


def series_row(s):
    """One FRED series record, trimmed to what the page shows."""
    return {
        'id': s.get('id'),
        'title': s.get('title') or s.get('id'),
        'units': s.get('units') or '',
        'unitsShort': s.get('units_short') or '',
        'frequency': s.get('frequency') or '',
        'frequencyShort': s.get('frequency_short') or '',
        'seasonal': s.get('seasonal_adjustment_short') or '',
        'start': s.get('observation_start'),
        'end': s.get('observation_end'),
        'updated': s.get('last_updated'),
        'popularity': s.get('popularity'),
    }


async def _api(ctx, path, params):
    key = _key()
    if not key:
        raise EngineError(NO_KEY)
    r = await datahub.get(ctx.http, 'fred', API + path, params={**params, 'api_key': key, 'file_type': 'json'})
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code != 200:
        # FRED's own message (e.g. "Bad Request. The value for variable api_key is not registered."); never the URL
        raise EngineError(f"FRED: {data.get('error_message') or f'HTTP {r.status_code}'}")
    return data


@handler('fred.search')
async def search(ctx, msg):
    """Series matching the words, most popular first: {results, count, needsKey}."""
    text = clean_text(msg.get('text'))
    if not _key():
        return {'results': [], 'count': 0, 'needsKey': True}

    async def load():
        data = await _api(ctx, 'series/search', {'search_text': text, 'limit': 60, 'order_by': 'popularity', 'sort_order': 'desc'})
        return {'results': [series_row(s) for s in data.get('seriess', [])], 'count': data.get('count', 0), 'needsKey': False}
    return await ctx.cached(('fred', 'search', text.lower()), SEARCH_SECONDS, load, persist=True, stale_ok=True)


@handler('fred.category')
async def category(ctx, msg):
    """One FRED category: its path from the top, its sub-categories and its most popular series. 0 = the top."""
    try:
        cid = int(msg.get('categoryId') or 0)
    except (TypeError, ValueError):
        raise EngineError('Bad category') from None
    if cid < 0:
        raise EngineError('Bad category')
    if not _key():
        return {'needsKey': True, 'path': [], 'children': [], 'series': []}

    async def load():
        children = await _api(ctx, 'category/children', {'category_id': cid})
        series = await _api(ctx, 'category/series', {'category_id': cid, 'limit': 100, 'order_by': 'popularity', 'sort_order': 'desc'}) if cid else {}
        path, at = [], cid
        for _ in range(12):  # FRED's tree is a few levels deep
            if not at:
                break
            cats = (await _api(ctx, 'category', {'category_id': at})).get('categories') or []
            if not cats:
                break
            path.insert(0, {'id': cats[0].get('id'), 'name': cats[0].get('name')})
            at = cats[0].get('parent_id')
        return {'needsKey': False, 'path': path,
                'children': [{'id': c.get('id'), 'name': c.get('name')} for c in children.get('categories', [])],
                'series': [series_row(s) for s in series.get('seriess', [])]}
    return await ctx.cached(('fred', 'category', cid), CATEGORY_SECONDS, load, persist=True, stale_ok=True)


def next_release(dates, today):
    """The first release date on or after today from FRED's release/dates rows (sorted or not), else None."""
    upcoming = sorted(d['date'] for d in dates if d.get('date') and d['date'] >= today)
    return upcoming[0] if upcoming else None


@handler('fred.info')
async def info(ctx, msg):
    """A series' details: title, units, frequency, FRED's notes, its release and the next release date."""
    sid = clean_id(msg.get('series'))
    if not _key():
        return {'id': sid, 'needsKey': True}

    async def load():
        data = await _api(ctx, 'series', {'series_id': sid})
        rows = data.get('seriess') or []
        if not rows:
            raise EngineError(f'FRED has no series {sid}')
        out = {**series_row(rows[0]), 'notes': (rows[0].get('notes') or '').strip()[:4000], 'needsKey': False,
               'release': None, 'nextRelease': None}
        try:
            rel = ((await _api(ctx, 'series/release', {'series_id': sid})).get('releases') or [None])[0]
            if rel:
                out['release'] = {'id': rel.get('id'), 'name': rel.get('name'), 'link': rel.get('link')}
                today = dt.date.today().isoformat()
                dates = await _api(ctx, 'release/dates', {'release_id': rel.get('id'), 'realtime_start': today,
                                                         'include_release_dates_with_no_data': 'true', 'sort_order': 'asc', 'limit': 10})
                out['nextRelease'] = next_release(dates.get('release_dates') or [], today)
        except EngineError:
            pass  # the details still show without the release line
        return out
    return await ctx.cached(('fred', 'info', sid), INFO_SECONDS, load, persist=True, stale_ok=True)
