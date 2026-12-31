/**
 * Journal → Activity: everything the AI assistant did in the page (and your Undos), newest first. Read-only: the log
 * can't be edited or deleted from the page. Saved by the helper (helper 108+); older helpers show this tab's entries.
 */
import { loadActivity, onActivity, type ActivityEntry } from '../ai/activity';
import { h } from '../ui/dom';

const KIND_WORDS: Record<ActivityEntry['kind'], string> = { read: 'Looked up', view: 'Changed the view', mutate: 'Saved change' };
const OUTCOME_WORDS: Record<ActivityEntry['outcome'], string> = { ran: 'Done', refused: 'You said no', cancelled: 'Cancelled', failed: 'Didn’t work', undone: 'Undone' };

/** When, in the owner's own clock (12-hour). */
const when = (at: number) => new Date(at * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function activityView(): { el: HTMLElement; stop: () => void } {
  const note = h('p', { class: 'muted small' });
  const list = h('div', { class: 'jr-activity' });
  const el = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h3', {}, 'Assistant activity')), note, list);
  const draw = async () => {
    const { entries, saved } = await loadActivity();
    note.textContent = saved
      ? 'Everything the AI assistant did in the page, kept on your computer (newest 2,000). It never placed, changed or cancelled an order.'
      : 'Everything the AI assistant did in this tab. Once the helper updates, the log is kept on your computer too.';
    list.replaceChildren(
      ...(entries.length
        ? [
            h(
              'table',
              { class: 'jr-activity-table' },
              h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'What'), h('th', {}, 'Kind'), h('th', {}, 'Result'))),
              h(
                'tbody',
                {},
                ...entries.map((e) =>
                  h(
                    'tr',
                    { class: `act-${e.outcome}` },
                    h('td', { class: 'num' }, when(e.at)),
                    h('td', {}, e.summary || e.action.replace(/_/g, ' ')),
                    h('td', { class: 'muted' }, e.actor === 'owner' ? 'You' : KIND_WORDS[e.kind] ?? e.kind),
                    h('td', {}, OUTCOME_WORDS[e.outcome] ?? e.outcome),
                  ),
                ),
              ),
            ),
          ]
        : [h('div', { class: 'empty-state' }, 'Nothing yet. When you ask the AI assistant to do something on screen (open a chart, add an indicator, build a model portfolio), it shows up here.')]),
    );
  };
  void draw();
  const stop = onActivity(() => void draw());
  return { el, stop };
}
