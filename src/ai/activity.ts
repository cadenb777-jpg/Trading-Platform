/**
 * The assistant's activity log and the before/after card for saved changes (owner, 2026-12-30: "require explicit
 * confirmation + diff preview before mutating, and log every action"). Entries go to the helper (audit.add, kept in
 * platform.db with private details masked) when it's new enough, and always to a short list in this tab, so Journal →
 * Activity has something to show on older helpers too.
 */
import { auditReady, engineRequest } from '../data/schwab';
import { h, openModal } from '../ui/dom';
import type { ActionKind, ActionResult, DiffPreview } from './actions';

export type Outcome = 'ran' | 'refused' | 'cancelled' | 'failed' | 'undone';

export interface ActivityEntry {
  at: number;
  actor: 'assistant' | 'owner';
  action: string;
  kind: ActionKind;
  outcome: Outcome;
  summary: string;
  args?: unknown;
  preview?: DiffPreview;
}

const LOCAL_MAX = 200;
const local: ActivityEntry[] = [];
const listeners = new Set<() => void>();

/** How an action ended, from its result (pure; tested): refusals by the owner and cancellations are told apart. */
export function outcomeOf(result: Pick<ActionResult, 'ok' | 'message'>): Outcome {
  if (result.ok) return 'ran';
  const m = result.message.toLowerCase();
  if (m.includes('owner said no')) return 'refused';
  if (m.startsWith('stopped') || m.includes('timed out') || m.includes('too late')) return 'cancelled';
  return 'failed';
}

export function logActivity(entry: Omit<ActivityEntry, 'at'>): void {
  const e: ActivityEntry = { at: Date.now() / 1000, ...entry };
  local.unshift(e);
  if (local.length > LOCAL_MAX) local.length = LOCAL_MAX;
  if (auditReady()) engineRequest('audit.add', { entry: e }, 15000).catch(() => {});
  for (const fn of listeners) fn();
}

export function onActivity(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The log: the helper's saved copy when it has one, else this tab's list. */
export async function loadActivity(): Promise<{ entries: ActivityEntry[]; saved: boolean }> {
  if (!auditReady()) return { entries: [...local], saved: false };
  try {
    const r = await engineRequest<{ entries: ActivityEntry[] }>('audit.list', { limit: 300 }, 15000);
    return { entries: r.entries, saved: true };
  } catch {
    return { entries: [...local], saved: false };
  }
}

/** The before/after card: resolves true only when the owner presses the confirm button. */
export function confirmPreview(p: DiffPreview): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const answer = (yes: boolean) => {
      if (answered) return;
      answered = true;
      close();
      resolve(yes);
    };
    const allOk = p.checks.every((c) => c.ok);
    const yes = h('button', { type: 'button', class: 'btn primary', onclick: () => answer(true), disabled: !allOk }, 'Make this change') as HTMLButtonElement;
    const body = h(
      'div',
      { class: 'dp' },
      h('p', { class: 'muted small' }, 'The AI assistant wants to change something that is saved. Nothing happens until you press the button.'),
      h(
        'table',
        { class: 'dp-table' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Now'), h('th', {}, 'After'))),
        h('tbody', {}, ...p.rows.map((r) => h('tr', {}, h('td', {}, r.label), h('td', { class: 'muted' }, r.before), h('td', {}, r.after)))),
      ),
      h('ul', { class: 'dp-checks' }, ...p.checks.map((c) => h('li', { class: c.ok ? 'ok' : 'bad' }, h('span', { 'aria-hidden': 'true' }, c.ok ? '✓ ' : '✕ '), c.text))),
      h('p', { class: 'dp-touches small' }, h('b', {}, 'Changes: '), p.touches.join(' · ')),
      h('div', { class: 'dp-buttons' }, h('button', { type: 'button', class: 'btn', onclick: () => answer(false) }, 'Cancel'), yes),
    );
    const close = openModal(p.title, body, { wide: true, onClose: () => answer(false) });
    (allOk ? yes : (body.querySelector('.dp-buttons .btn') as HTMLButtonElement))?.focus();
  });
}
