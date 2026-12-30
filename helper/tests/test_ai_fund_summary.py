"""A fund's AI summary asks about holdings, costs and income, never revenue or margins (BLOX, 2026-12-30)."""
import asyncio
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

try:
    from engine import ai
except Exception:  # optional AI packages missing
    ai = None


@unittest.skipIf(ai is None, 'AI module not available')
class FundSummary(unittest.TestCase):
    def ask(self, **msg):
        sent = {}

        async def fake_converse(ctx, messages, emit):
            sent['text'] = messages[0]['content'][0]['text']
            return 'ok', None

        real = ai.converse
        ai.converse = fake_converse
        try:
            asyncio.run(ai.insight(None, {'topic': 'research', 'symbol': 'BLOX', 'data': {}, **msg}))
        finally:
            ai.converse = real
        return sent['text']

    def test_fund_gets_the_fund_prompt(self):
        text = self.ask(asset='fund')
        self.assertIn('not an operating company', text)
        self.assertIn('expense ratio', text)
        self.assertNotIn('business quality', text)

    def test_company_and_older_pages_keep_the_company_prompt(self):
        for msg in ({'asset': 'company'}, {}):
            self.assertIn('business quality', self.ask(**msg))


if __name__ == '__main__':
    unittest.main()
