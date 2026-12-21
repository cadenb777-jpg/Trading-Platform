"""Helper 106: the FRED explorer (search, categories, series details)."""
import asyncio
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from engine import fredexplorer as fx  # noqa: E402
from engine.core import EngineError  # noqa: E402


class Ctx:
    """Runs load() straight away (no cache)."""

    async def cached(self, key, max_age, load, persist=False, stale_ok=False):
        self.key = key
        return await load()


CPI = {'id': 'CPIAUCSL', 'title': 'Consumer Price Index for All Urban Consumers: All Items in U.S. City Average',
       'units': 'Index 1982-1984=100', 'units_short': 'Index 1982-1984=100', 'frequency': 'Monthly', 'frequency_short': 'M',
       'seasonal_adjustment_short': 'SA', 'observation_start': '1947-01-01', 'observation_end': '2026-11-01',
       'last_updated': '2026-12-10 07:44:02-06', 'popularity': 95, 'notes': 'The Consumer Price Index ...'}


def run(coro):
    return asyncio.run(coro)


class Ids(unittest.TestCase):
    def test_clean_ids_are_capitals(self):
        self.assertEqual(fx.clean_id(' cpiaucsl '), 'CPIAUCSL')
        self.assertEqual(fx.clean_id('BAMLH0A0HYM2'), 'BAMLH0A0HYM2')

    def test_refuses_anything_that_could_reach_a_url_or_key(self):
        for bad in ('', None, 'CPI AUC', 'CPI&api_key=x', '../x', 'A' * 41):
            with self.assertRaises(EngineError, msg=repr(bad)):
                fx.clean_id(bad)

    def test_search_text_is_trimmed_and_needed(self):
        self.assertEqual(fx.clean_text('  consumer   price  index '), 'consumer price index')
        with self.assertRaises(EngineError):
            fx.clean_text('   ')


class Rows(unittest.TestCase):
    def test_series_row_keeps_what_the_page_shows(self):
        r = fx.series_row(CPI)
        self.assertEqual(r['id'], 'CPIAUCSL')
        self.assertEqual(r['frequency'], 'Monthly')
        self.assertEqual(r['seasonal'], 'SA')
        self.assertEqual(r['start'], '1947-01-01')
        self.assertNotIn('notes', r)

    def test_next_release_is_the_first_date_from_today(self):
        dates = [{'date': '2027-01-13'}, {'date': '2026-12-10'}, {'date': '2026-12-15'}]
        self.assertEqual(fx.next_release(dates, '2026-12-15'), '2026-12-15')
        self.assertEqual(fx.next_release(dates, '2026-12-16'), '2027-01-13')
        self.assertIsNone(fx.next_release(dates, '2027-02-01'))


class WithoutKey(unittest.TestCase):
    def test_every_request_says_a_key_is_needed_and_calls_nothing(self):
        with mock.patch.object(fx, '_key', return_value=None), mock.patch.object(fx.datahub, 'get') as get:
            self.assertTrue(run(fx.search(Ctx(), {'text': 'cpi'}))['needsKey'])
            self.assertTrue(run(fx.category(Ctx(), {'categoryId': 0}))['needsKey'])
            self.assertTrue(run(fx.info(Ctx(), {'series': 'CPIAUCSL'}))['needsKey'])
            get.assert_not_called()


class WithKey(unittest.TestCase):
    def test_search_asks_by_popularity_and_trims_rows(self):
        calls = []

        async def api(ctx, path, params):
            calls.append((path, params))
            return {'seriess': [CPI], 'count': 1}
        with mock.patch.object(fx, '_key', return_value='k'), mock.patch.object(fx, '_api', api):
            ctx = Ctx()
            out = run(fx.search(ctx, {'text': 'Consumer Price Index'}))
        self.assertEqual(out['results'][0]['id'], 'CPIAUCSL')
        self.assertEqual(calls[0][0], 'series/search')
        self.assertEqual(calls[0][1]['order_by'], 'popularity')
        self.assertEqual(ctx.key, ('fred', 'search', 'consumer price index'))

    def test_category_walks_up_to_the_top(self):
        tree = {125: {'id': 125, 'name': 'Prices', 'parent_id': 32455}, 32455: {'id': 32455, 'name': 'Prices root', 'parent_id': 0}}

        async def api(ctx, path, params):
            cid = params.get('category_id')
            if path == 'category/children':
                return {'categories': [{'id': 9, 'name': 'Consumer Price Indexes (CPI and PCE)', 'parent_id': cid}]}
            if path == 'category/series':
                return {'seriess': [CPI]}
            return {'categories': [tree[cid]]}
        with mock.patch.object(fx, '_key', return_value='k'), mock.patch.object(fx, '_api', api):
            out = run(fx.category(Ctx(), {'categoryId': 125}))
        self.assertEqual([p['name'] for p in out['path']], ['Prices root', 'Prices'])
        self.assertEqual(out['children'][0]['id'], 9)
        self.assertEqual(out['series'][0]['id'], 'CPIAUCSL')

    def test_info_keeps_details_when_the_release_lookup_fails(self):
        async def api(ctx, path, params):
            if path == 'series':
                return {'seriess': [CPI]}
            raise EngineError('FRED: HTTP 500')
        with mock.patch.object(fx, '_key', return_value='k'), mock.patch.object(fx, '_api', api):
            out = run(fx.info(Ctx(), {'series': 'cpiaucsl'}))
        self.assertEqual(out['title'], CPI['title'])
        self.assertTrue(out['notes'].startswith('The Consumer'))
        self.assertIsNone(out['release'])

    def test_api_errors_name_fred_not_the_url(self):
        class R:
            status_code = 400

            def json(self):
                return {'error_message': 'Bad Request. The series does not exist.'}

        async def get(*a, **k):
            return R()
        with mock.patch.object(fx, '_key', return_value='secret-key'), mock.patch.object(fx.datahub, 'get', get):
            with self.assertRaises(EngineError) as e:
                run(fx._api(object.__new__(type('C', (), {'http': None})), 'series', {'series_id': 'X'}))
        self.assertIn('does not exist', str(e.exception))
        self.assertNotIn('secret-key', str(e.exception))


if __name__ == '__main__':
    unittest.main()
