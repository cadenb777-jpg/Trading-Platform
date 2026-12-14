/**
 * Macro → Growth this quarter: "Debt payments against income" and "Banks' card lending" blocks, after "Households
 * behind on their cards" (burden, then strain, then the lenders' response). Each loads on its own with its own as-of
 * stamp and Retry, so a failure leaves one line and never hides the panel's main reading. FRED through macro.series
 * raw with the full history (HISTORY_SINCE). Maths in householdCredit.ts.
 */
import { asOfStamp } from '../ui/dataHealth';
import { h } from '../ui/dom';
import { rangeTrack } from '../ui/viz';
import { rounded, signed } from './conditions';
import { monthLabel } from './expectations';
import { failed, link, older, raw, subBlock } from './fred';
import { cardLending, cardLendingWords, debtService, debtServiceWords, LENDING_STEP, moveWords, type CardLending } from './householdCredit';
import { HISTORY_SINCE } from './sahm';
import { quarterLabel } from './slackCards';

const oldest = (replies: unknown[]) => replies.slice(1).reduce<unknown>((a, b) => older(a, b), replies[0]);

export function debtServiceBlock(): HTMLElement {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Loading the Fed’s household debt service ratio from FRED…'));
  const stamp = asOfStamp('fred', { source: 'FRED' });
  const el = subBlock('Debt payments against income', 'debtService', body, stamp.el);
  // the total is needed; the two parts and the recession dates only add detail
  Promise.all([raw('TDSP', HISTORY_SINCE), raw('MDSP', HISTORY_SINCE).catch(() => null), raw('CDSP', HISTORY_SINCE).catch(() => null), raw('USREC', HISTORY_SINCE).catch(() => null)])
    .then(([tdsp, mdsp, cdsp, usrec]) => {
      stamp.el.replaceWith(asOfStamp('fred', { reply: oldest([tdsp.reply, mdsp?.reply, cdsp?.reply, usrec?.reply].filter(Boolean)), source: 'FRED' }).el);
      const x = debtService(tdsp.data, mdsp?.data ?? [], cdsp?.data ?? [], usrec?.data ?? []);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no household debt service readings right now.'));
        return;
      }
      body.replaceChildren(
        h('div', { class: 'md-head' }, h('b', { class: 'md-value num' }, `${x.total.toFixed(2)}%`), h('span', { class: 'muted small' }, `of income after tax goes on debt payments, ${quarterLabel(x.quarter)}`)),
        rangeTrack({
          low: x.low.value,
          high: x.peak.value,
          value: x.total,
          format: (v) => `${v.toFixed(2)}%`,
          title: `Lowest to highest quarter since ${x.since.slice(0, 4)}`,
          caption: `Left end ${quarterLabel(x.low.quarter)}, right end ${quarterLabel(x.peak.quarter)}. Right is a heavier burden.`,
        }),
        h('p', { class: 'small' }, debtServiceWords(x)),
        mdsp == null || cdsp == null ? h('p', { class: 'muted small' }, 'The mortgage and consumer parts (MDSP, CDSP) couldn’t be loaded right now, so only the total is shown.') : '',
        h(
          'p',
          { class: 'muted small' },
          'Source: FRED ',
          link('TDSP', 'Household debt service payments as a percent of disposable personal income (Federal Reserve)', '%'),
          ', ',
          link('MDSP', 'Mortgage debt service payments as a percent of disposable personal income (Federal Reserve)', '%'),
          ', ',
          link('CDSP', 'Consumer debt service payments as a percent of disposable personal income (Federal Reserve)', '%'),
          ` (quarterly, seasonally adjusted; history from ${x.since.slice(0, 4)}) and `,
          link('USREC', 'NBER recession months', 'pts'),
          '. Required payments of interest and principal, estimated by the Fed. Dynan, Johnson and Pence (2003). A reading of the economy, not a market signal.',
        ),
      );
    })
    .catch(() => body.replaceChildren(failed(() => el, 'The debt service ratio', debtServiceBlock)));
  return el;
}

const READ_LABEL = { tightening: 'Tightening', steady: 'About steady', easing: 'Easing' } as const;

/** What happened to late card payments around past spells of surveys, by what banks did (a record, no fitted rule). */
function recordTable(x: CardLending): HTMLElement {
  // signed figures keep the table narrow on a phone; the words above say them as rises and falls
  const cell = (v: number | null, n: number, up: number) =>
    v == null
      ? h('td', { class: 'muted', title: 'no spell with a card reading a year apart' }, '—')
      : h('td', { class: 'num', title: `median of ${n} spell${n === 1 ? '' : 's'}: ${moveWords(v)}; rose in ${up} of ${n}` }, `${rounded(v, 2) > 0 ? '+' : ''}${signed(v, 2)}`);
  return h(
    'table',
    { class: 'data-table lend-table' },
    h('caption', { class: 'muted small' }, `Change in the share of card balances paid late (median, points) over the year before and after each spell began, spells starting ${monthLabel(x.recordSince!)} to ${monthLabel(x.recordUntil!)}`),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Banks'), h('th', { scope: 'col' }, 'Spells'), h('th', { scope: 'col' }, 'Year before'), h('th', { scope: 'col' }, 'Year after'))),
    h(
      'tbody',
      {},
      ...x.record.map((r) =>
        h(
          'tr',
          { class: r.read === x.read ? 'lend-now' : '' },
          h('td', {}, READ_LABEL[r.read], r.read === x.read ? h('span', { class: 'muted small' }, ' (now)') : ''),
          h('td', { class: 'num' }, String(r.spells)),
          cell(r.before, r.beforeN, r.beforeUp),
          cell(r.after, r.afterN, r.afterUp),
        ),
      ),
    ),
  );
}

export function cardLendingBlock(): HTMLElement {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Loading the Fed’s loan officer survey from FRED…'));
  const stamp = asOfStamp('fred', { source: 'FRED' });
  const el = subBlock('Banks’ card lending', 'cardLending', body, stamp.el);
  Promise.all([raw('DRTSCLCC', HISTORY_SINCE), raw('DRCCLACBS', HISTORY_SINCE).catch(() => null)])
    .then(([net, card]) => {
      stamp.el.replaceWith(asOfStamp('fred', { reply: oldest([net.reply, card?.reply].filter(Boolean)), source: 'FRED' }).el);
      const x = cardLending(net.data, card?.data ?? []);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no loan officer survey readings for credit cards right now.'));
        return;
      }
      body.replaceChildren(
        h(
          'div',
          { class: 'md-head' },
          h('b', { class: 'md-value num' }, `${x.net > 0 ? '+' : ''}${signed(x.net, 1)}%`),
          h('span', { class: `md-read${x.read === 'tightening' ? ' tight' : ''}` }, x.read === 'tightening' ? 'Tightening' : x.read === 'easing' ? 'Easing' : 'About steady'),
          h('span', { class: 'muted small' }, `net share of banks tightening card standards, ${monthLabel(x.quarter)} survey`),
        ),
        rangeTrack({
          low: x.low,
          high: x.high,
          value: x.net,
          format: (v) => `${v > 0 ? '+' : ''}${signed(v, 1)}`,
          title: `Most easing to most tightening since ${x.since.slice(0, 4)}`,
          // a mark outside the loaded range would be pinned to the end of the track, in the wrong place
          marks: [
            { value: -LENDING_STEP, label: 'Broad easing' },
            { value: LENDING_STEP, label: 'Broad tightening' },
          ].filter((m) => m.value >= x.low && m.value <= x.high),
          caption: `Marks: ${LENDING_STEP} points either side of zero, where the reading turns to easing or tightening. Right is tighter.`,
        }),
        h('p', { class: 'small' }, cardLendingWords(x, card != null)),
        x.record.length ? recordTable(x) : '',
        h(
          'p',
          { class: 'muted small' },
          'Source: FRED ',
          link('DRTSCLCC', 'Net percentage of banks tightening standards for credit card loans (Senior Loan Officer Survey)', '%'),
          ` (quarterly, history from ${x.since.slice(0, 4)}; positive = more banks tightening than easing) and `,
          link('DRCCLACBS', 'Delinquency rate on credit card loans, all commercial banks (Federal Reserve)', '%'),
          '. Lown and Morgan (2006). A record of what followed, not a forecast or a market signal.',
        ),
      );
    })
    .catch(() => body.replaceChildren(failed(() => el, 'The loan officer survey', cardLendingBlock)));
  return el;
}
