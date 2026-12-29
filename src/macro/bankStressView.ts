/**
 * Bodies of "Deposits: small against large banks" and "Borrowing at the discount window" in Bonds → Bond market →
 * Credit and reserves (the panel draws their titles). Each loads on its own from FRED through macro.series raw, so a
 * failure leaves one line with Retry and never delays the panel. Maths in bankStress.ts.
 */
import { asOfStamp } from '../ui/dataHealth';
import { h } from '../ui/dom';
import { themedSpark } from '../invest/moneyDeskView';
import { billions, dayLabel, depositGap, depositWords, discountWindow, windowWords } from './bankStress';
import { rounded, signed } from './conditions';
import { failed, link, older, raw } from './fred';
import { HISTORY_SINCE } from './sahm';

const oldest = (replies: unknown[]) => replies.slice(1).reduce<unknown>((a, b) => older(a, b), replies[0]);
const fetched = <T>(v: T) => v;
/** A FRED download failure gets Retry; anything else is a drawing error, logged and said plainly. */
export function drawFailed(err: Error & { fetch?: boolean }, what: string, section: () => HTMLElement, rebuild: () => HTMLElement): HTMLElement {
  if (!err.fetch) console.error(`${what}:`, err);
  return err.fetch
    ? failed(section, what, rebuild)
    : h('p', { class: 'muted small' }, `${what} couldn’t be drawn (an error in this page, logged for Send diagnostics).`);
}
const pts1 = (v: number) => `${rounded(v, 1) > 0 ? '+' : ''}${signed(v, 1)} pts`;

export function depositBody(): HTMLElement {
  const body = h('div', { class: 'md-body' }, h('p', { class: 'muted small' }, 'Loading weekly bank deposits from FRED…'));
  Promise.all([raw('DPSSCBW027SBOG', HISTORY_SINCE), raw('DPSLCBW027SBOG', HISTORY_SINCE)])
    .then(fetched, (err: Error) => Promise.reject(Object.assign(err, { fetch: true })))
    .then(([small, large]) => {
      const x = depositGap(small.data, large.data);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no week with deposits at both small and large banks right now.'));
        return;
      }
      body.replaceChildren(
        h(
          'div',
          { class: 'md-head' },
          h('b', { class: 'md-value num' }, x.gap == null ? '—' : pts1(x.gap)),
          // amber only when small banks are further behind than in 9 of 10 weeks on record
          h('span', { class: `md-read${x.gap != null && x.gap < 0 && x.weeks > 0 && x.lower / x.weeks <= 0.1 ? ' tight' : ''}` }, x.gap == null ? 'No year to compare' : x.gap < 0 ? 'Small banks behind' : x.gap > 0 ? 'Small banks ahead' : 'Level'),
          h('span', { class: 'muted small' }, `small minus large banks’ deposit growth over a year, week to ${dayLabel(x.week)}`),
        ),
        h('p', { class: 'small' }, depositWords(x)),
        h(
          'p',
          { class: 'muted small' },
          asOfStamp('fred', { reply: oldest([small.reply, large.reply]), source: 'FRED' }).el,
          ' ',
          link('DPSSCBW027SBOG', 'Deposits, small domestically chartered commercial banks (Federal Reserve H.8)', 'bn $'),
          ' and ',
          link('DPSLCBW027SBOG', 'Deposits, large domestically chartered commercial banks (Federal Reserve H.8)', 'bn $'),
          ' (weekly, seasonally adjusted). Drechsler, Savov and Schnabl (2017).',
        ),
      );
    })
    // a download failure offers Retry; a drawing error is logged and said as such (Retry wouldn't fix it)
    .catch((err: Error) => body.replaceChildren(drawFailed(err, 'Weekly bank deposits', () => body, depositBody)));
  return body;
}

export function windowBody(): HTMLElement {
  const body = h('div', { class: 'md-body' }, h('p', { class: 'muted small' }, 'Loading discount window borrowing from FRED…'));
  raw('WLCFLPCL', HISTORY_SINCE)
    .then(fetched, (err: Error) => Promise.reject(Object.assign(err, { fetch: true })))
    .then((w) => {
      const x = discountWindow(w.data);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no discount window readings right now.'));
        return;
      }
      body.replaceChildren(
        h(
          'div',
          { class: 'md-head' },
          h('b', { class: 'md-value num' }, billions(x.amount)),
          h('span', { class: 'muted small' }, `owed to the Fed, week to ${dayLabel(x.week)}`),
          themedSpark(w.data.slice(-260).map((p) => p.value / 1000), null, 'Primary credit owed to the Fed, last 5 years (weekly, $ billions)'),
        ),
        h('p', { class: 'small' }, windowWords(x)),
        h(
          'p',
          { class: 'muted small' },
          asOfStamp('fred', { reply: w.reply, source: 'FRED' }).el,
          ' ',
          link('WLCFLPCL', 'Primary credit, Wednesday level (Federal Reserve H.4.1)', 'm $'),
          ' (weekly). Armantier, Ghysels, Sarkar and Shrader (2015).',
        ),
      );
    })
    .catch((err: Error) => body.replaceChildren(drawFailed(err, 'Discount window borrowing', () => body, windowBody)));
  return body;
}
