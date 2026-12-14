/**
 * "Bank lending, week by week" (Macro → Growth this quarter, after Banks' card lending) and "Property loans behind"
 * (inside Bonds → Bond market → Credit and reserves). Each loads on its own from FRED through macro.series raw, with
 * its own as-of stamp and Retry, so a failure leaves one line. Maths in bankCredit.ts.
 */
import { asOfStamp } from '../ui/dataHealth';
import { h } from '../ui/dom';
import { rangeTrack } from '../ui/viz';
import { themedSpark } from '../invest/moneyDeskView';
import { creLoans, creWords, loanGrowth, loanGrowthWords, quarterName, type LoanGrowth } from './bankCredit';
import { rounded, signed } from './conditions';
import { monthLabel } from './expectations';
import { failed, link, older, raw, subBlock } from './fred';
import { HISTORY_SINCE } from './sahm';

const oldest = (replies: unknown[]) => replies.slice(1).reduce<unknown>((a, b) => older(a, b), replies[0]);
const pct1 = (v: number) => `${rounded(v, 1) > 0 ? '+' : ''}${signed(v, 1)}%`;

function recordTable(x: LoanGrowth): HTMLElement {
  return h(
    'table',
    { class: 'data-table lend-table' },
    h('caption', { class: 'muted small' }, 'Loan growth over a year, in the week before each recession began and a year later'),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Recession began'), h('th', { scope: 'col' }, 'Week before'), h('th', { scope: 'col' }, 'A year later'))),
    h(
      'tbody',
      {},
      ...x.record.map((r) => h('tr', {}, h('td', {}, monthLabel(r.start)), h('td', { class: 'num' }, pct1(r.before)), r.after == null ? h('td', { class: 'muted' }, '—') : h('td', { class: 'num' }, pct1(r.after)))),
    ),
  );
}

export function loanGrowthBlock(): HTMLElement {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Loading the Fed’s weekly bank lending figures from FRED…'));
  const stamp = asOfStamp('fred', { source: 'FRED' });
  const el = subBlock('Bank lending, week by week', 'bankLoans', body, stamp.el);
  // loans are needed; the CPI and the recession dates only add the real figure and the record
  Promise.all([raw('TOTLL', HISTORY_SINCE), raw('CPIAUCSL', HISTORY_SINCE).catch(() => null), raw('USREC', HISTORY_SINCE).catch(() => null)])
    .then(([loans, cpi, usrec]) => {
      stamp.el.replaceWith(asOfStamp('fred', { reply: oldest([loans.reply, cpi?.reply, usrec?.reply].filter(Boolean)), source: 'FRED' }).el);
      const x = loanGrowth(loans.data, cpi?.data ?? [], usrec?.data ?? []);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no weekly bank lending figures right now.'));
        return;
      }
      body.replaceChildren(
        h(
          'div',
          { class: 'md-head' },
          h('b', { class: 'md-value num' }, x.year == null ? '—' : pct1(x.year)),
          h('span', { class: 'muted small' }, `bank loans and leases over a year, week to ${new Date(`${x.week}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`),
        ),
        x.year != null && x.low != null && x.high != null
          ? rangeTrack({
              low: x.low,
              high: x.high,
              value: rounded(x.year, 1),
              format: pct1,
              title: `Slowest to fastest year since ${x.since!.slice(0, 4)}`,
              marks: x.median == null ? [] : [{ value: rounded(x.median, 1), label: 'Median week' }],
              caption: 'Mark: the median week. Right is faster lending.',
            })
          : '',
        h('p', { class: 'small' }, loanGrowthWords(x, usrec != null)),
        x.record.length ? recordTable(x) : '',
        cpi == null ? h('p', { class: 'muted small' }, 'The CPI (CPIAUCSL) couldn’t be loaded right now, so there is no real growth figure.') : '',
        h(
          'p',
          { class: 'muted small' },
          'Source: FRED ',
          link('TOTLL', 'Loans and leases in bank credit, all commercial banks (Federal Reserve H.8)', 'bn $'),
          ' (weekly, seasonally adjusted), ',
          link('CPIAUCSL', 'Consumer price index', 'index'),
          ' and ',
          link('USREC', 'NBER recession months', 'pts'),
          '. Bernanke and Blinder (1988). A reading of the economy, not a market signal.',
        ),
      );
    })
    .catch(() => body.replaceChildren(failed(() => el, 'The weekly bank lending figures', loanGrowthBlock)));
  return el;
}

/** The body of the "Property loans behind" block in Credit and reserves (the panel draws its title). */
export function creBody(): HTMLElement {
  const body = h('div', { class: 'md-body' }, h('p', { class: 'muted small' }, 'Loading commercial real estate loan delinquency from FRED…'));
  Promise.all([raw('DRCRELEXFACBS', HISTORY_SINCE), raw('COMREPUSQ159N', HISTORY_SINCE).catch(() => null)])
    .then(([cre, prices]) => {
      const x = creLoans(cre.data, prices?.data ?? []);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no commercial real estate delinquency readings right now.'));
        return;
      }
      const recent = cre.data.slice(-40).map((p) => p.value);
      body.replaceChildren(
        h(
          'div',
          { class: 'md-head' },
          h('b', { class: 'md-value num' }, `${x.rate.toFixed(2)}%`),
          h('span', { class: 'muted small' }, `30+ days late or not earning interest, ${quarterName(x.quarter)}`),
          themedSpark(recent, null, 'Commercial real estate loans 30+ days late or not earning interest at US banks, last 10 years (quarterly, %)'),
        ),
        h('p', { class: 'small' }, creWords(x, prices != null)),
        h(
          'p',
          { class: 'muted small' },
          asOfStamp('fred', { reply: oldest([cre.reply, prices?.reply].filter(Boolean)), source: 'FRED' }).el,
          ' ',
          link('DRCRELEXFACBS', 'Delinquency rate on commercial real estate loans excluding farmland, all commercial banks (Federal Reserve)', '%'),
          ' (quarterly, seasonally adjusted) and ',
          link('COMREPUSQ159N', 'Commercial property prices for the United States, change over a year (BIS)', '%'),
          '. The Fed’s Financial Stability Report watches both.',
        ),
      );
    })
    .catch(() => body.replaceChildren(failed(() => body, 'Commercial real estate delinquency', creBody)));
  return body;
}
