"""The assistant's activity log: entries are checked, masked and capped."""
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from engine import audit, store  # noqa: E402
from engine.core import EngineError  # noqa: E402


class CleanEntry(unittest.TestCase):
    def test_keeps_the_fields_and_defaults_unknown_values(self):
        e = audit.clean_entry({'action': 'add_indicator', 'kind': 'weird', 'outcome': 'nope', 'actor': 'x', 'summary': 'Added RSI', 'args': {'id': 'rsi'}}, now=100)
        self.assertEqual((e['action'], e['kind'], e['outcome'], e['actor'], e['at']), ('add_indicator', 'view', 'ran', 'assistant', 100.0))
        self.assertEqual(e['args'], {'id': 'rsi'})

    def test_refuses_entries_without_an_action(self):
        with self.assertRaises(EngineError):
            audit.clean_entry({'kind': 'read'})
        with self.assertRaises(EngineError):
            audit.clean_entry('not an object')

    def test_masks_keys_and_emails(self):
        e = audit.clean_entry({'action': 'x', 'summary': 'mail me at someone@example.com', 'args': {'note': 'key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789'}})
        self.assertNotIn('someone@example.com', e['summary'])
        self.assertNotIn('abcdefghijklmnopqrstuvwxyz0123456789', str(e['args']))

    def test_long_text_is_cut(self):
        e = audit.clean_entry({'action': 'x', 'why': 'w' * 5000})
        self.assertLessEqual(len(e['why']), audit.MAX_TEXT)


class Storage(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = (store.DB_PATH, store._db)
        store.DB_PATH, store._db = Path(self.tmp.name) / 'platform.db', None

    def tearDown(self):
        if store._db:
            store._db.close()
        store.DB_PATH, store._db = self.old
        self.tmp.cleanup()

    def test_the_page_cannot_write_or_delete_the_log_directly(self):
        self.assertIn('audit', store.ENGINE_ONLY)

    def test_only_the_newest_entries_are_kept(self):
        import asyncio
        old_keep = audit.KEEP
        audit.KEEP = 3
        try:
            for i in range(5):
                asyncio.run(audit.add(None, {'entry': {'action': f'a{i}'}}))
            names = [e['action'] for e in asyncio.run(audit.list_entries(None, {}))['entries']]
            self.assertEqual(len(names), 3)
            self.assertIn('a4', names)
            self.assertNotIn('a0', names)
        finally:
            audit.KEEP = old_keep


if __name__ == '__main__':
    unittest.main()
