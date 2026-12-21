/**
 * "Taxes withheld from pay" in Macro → Jobs market, after the Pay block (helper 107, macro.withheld; maths in
 * withheld.ts). Loads on its own with its own as-of stamp and Retry, so a failure leaves one line and never hides the
 * panel. An older helper gets the one "arrives with the update" line.
 */
import { engineRequest, withheldReady } from '../data/schwab';
import { asOfStamp } from '../ui/dataHealth';
import { h } from '../ui/dom';
import { rangeTrack } from '../ui/viz';
import { themedSpark } from '../invest/moneyDeskView';
import { whenReady } from '../invest/ratesDeskView';
import { dayLabel } from './bankStress';
import { rounded, signed } from './conditions';
import { subBlock } from './fred';
import { withheld, withheldWords, type WithheldRow } from './withheld';

interface Reply {
  rows: [string, number, number, number][];
  source: { name: string; url: string };
}

/** The statement is published each business day; a copy older than four days (a long weekend) is flagged. */
const DAILY_MS = 4 * 86_400_000;

function retryLine(what: string, el: () => HTMLElement): HTMLElement {
  return h(
    'p',
    { class: 'muted small' },
    `${what} couldn’t be loaded from the Treasury right now. `,
    h('button', { class: 'btn small', type: 'button', onclick: () => el().replaceWith(withheldBlock()) }, 'Retry'),
  );
}

export function withheldBlock(): HTMLElement {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Loading the Treasury’s daily statement…'));
  const stamp = asOfStamp(null, { source: 'U.S. Treasury', refreshMs: DAILY_MS });
  const el = subBlock('Taxes withheld from pay', 'withheldTaxes', body, stamp.el);
  // waits for a helper new enough (an older one gets the "arrives with the update" line) and loads once it connects
  whenReady(body, el, () => load(body, el, stamp), withheldReady);
  return el;
}

function load(body: HTMLElement, el: HTMLElement, stamp: ReturnType<typeof asOfStamp>) {
  body.replaceChildren(h('p', { class: 'muted small' }, 'Loading the Treasury’s daily statement…'));
  engineRequest<Reply>('macro.withheld', {}, 60_000)
    .then(
      (d) => d,
      (err: Error) => Promise.reject(Object.assign(err, { fetch: true })),
    )
    .then((d) => {
      stamp.el.replaceWith(asOfStamp(null, { reply: d, source: 'U.S. Treasury', refreshMs: DAILY_MS }).el);
      const rows: WithheldRow[] = d.rows.map(([date, today, mtd, fytd]) => ({ date, today, mtd, fytd }));
      const x = withheld(rows);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'The Treasury sent no withheld-tax days right now.'));
        return;
      }
      const long = x.windows[x.windows.length - 1];
      const g = long ? rounded(long.growth, 1) : null;
      body.replaceChildren(
        h(
          'div',
          { class: 'md-head' },
          h('b', { class: 'md-value num' }, g == null ? '—' : `${g > 0 ? '+' : ''}${signed(g, 1)}%`),
          h('span', { class: 'muted small' }, long ? `withheld from pay over the last ${long.days} business days against a year earlier, to ${dayLabel(x.date)}` : `newest statement ${dayLabel(x.date)}`),
          x.history.length > 1 ? themedSpark(x.history.slice(-260).map((p) => p.growth), 0, `Growth over ${long?.days ?? 60} business days against a year earlier, last ${Math.min(260, x.history.length)} days (%); the line is zero`) : '',
        ),
        g != null && x.low != null && x.high != null
          ? rangeTrack({
              low: x.low,
              high: x.high,
              value: g,
              format: (v) => `${v > 0 ? '+' : ''}${signed(v, 1)}%`,
              title: `Lowest to highest day since ${(x.since ?? x.date).slice(0, 4)}`,
              marks: [{ value: 0, label: 'Same as a year earlier' }],
              caption: 'Mark: zero, the same as a year earlier. Right is pay growing faster.',
            })
          : '',
        h('p', { class: 'small' }, withheldWords(x)),
        h(
          'p',
          { class: 'muted small' },
          'Source: ',
          h('a', { href: d.source.url, target: '_blank', rel: 'noopener noreferrer' }, d.source.name),
          ' ($ millions each business day; this format of the statement starts February 2023). A desk convention, not a published model. A reading of the economy, not a market signal.',
        ),
      );
    })
    .catch((err: Error & { fetch?: boolean }) => {
      if (!err.fetch) console.error('Taxes withheld from pay:', err);
      body.replaceChildren(err.fetch ? retryLine('The withheld-tax figures', () => el) : h('p', { class: 'muted small' }, 'The withheld-tax figures couldn’t be drawn (an error in this page, logged for Send diagnostics).'));
    });
}
