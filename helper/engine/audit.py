"""
The assistant's activity log (owner, 2026-12-30: "log every action"). Every action the AI assistant proposes or runs in
the page is kept here: read, view or saved change, ran / refused / cancelled, with the arguments masked by the same
redaction the diagnostics file uses (keys, account numbers, emails, home paths). Saved in platform.db (collection
'audit', engine-only: the page can add and read entries, never edit or delete them); the newest KEEP entries are kept.
"""
import time
import uuid

from . import store
from .core import EngineError, handler
from .diagnostics import redact

KEEP = 2000
KINDS = {'read', 'view', 'mutate'}
OUTCOMES = {'ran', 'refused', 'cancelled', 'failed', 'undone'}
MAX_TEXT = 500

store.COLLECTIONS.add('audit')
store.ENGINE_ONLY.add('audit')
store.APPEND_ONLY.add('audit')


def clean_entry(raw, now=None):
    """The entry that gets saved, checked and masked (pure apart from redaction; tested)."""
    if not isinstance(raw, dict):
        raise EngineError('An activity entry must be an object')
    action = str(raw.get('action') or '')[:80]
    if not action:
        raise EngineError('An activity entry needs its action name')
    kind = raw.get('kind') if raw.get('kind') in KINDS else 'view'
    outcome = raw.get('outcome') if raw.get('outcome') in OUTCOMES else 'ran'
    actor = 'owner' if raw.get('actor') == 'owner' else 'assistant'
    entry = {
        'id': uuid.uuid4().hex[:16],
        'at': float(now if now is not None else time.time()),
        'actor': actor,
        'action': action,
        'kind': kind,
        'outcome': outcome,
        'summary': str(raw.get('summary') or '')[:MAX_TEXT],
        'why': str(raw.get('why') or '')[:MAX_TEXT],
        'args': redact(raw.get('args') if isinstance(raw.get('args'), (dict, list)) else {}),
    }
    if isinstance(raw.get('preview'), dict):
        entry['preview'] = redact(raw['preview'])
    if raw.get('undoOf'):
        entry['undoOf'] = str(raw['undoOf'])[:40]
    entry['summary'] = redact(entry['summary'])
    entry['why'] = redact(entry['why'])
    return entry


def _prune():
    rows = store.db().execute('SELECT id FROM docs WHERE collection = ? ORDER BY updated DESC LIMIT -1 OFFSET ?', ('audit', KEEP)).fetchall()
    if rows:
        store.db().executemany('DELETE FROM docs WHERE collection = ? AND id = ?', [('audit', r[0]) for r in rows])
        store.db().commit()


@handler('audit.add')
async def add(ctx, msg):
    entry = clean_entry(msg.get('entry'))
    entry['updated'] = entry['at']
    saved = store.save_doc('audit', entry)
    _prune()
    return {'id': saved['id'] if isinstance(saved, dict) and 'id' in saved else entry['id']}


@handler('audit.list')
async def list_entries(ctx, msg):
    limit = max(1, min(500, int(msg.get('limit') or 200)))
    return {'entries': store.list_docs('audit')[:limit], 'keep': KEEP}
