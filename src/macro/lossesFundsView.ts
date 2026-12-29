/**
 * "Card losses written off" (Macro → Growth this quarter, after the cards block) and the body of "Savers' cash: money
 * funds against deposits" (Bonds → Bond market → Credit and reserves, which draws its title). Each loads on its own
 * from FRED through macro.series raw with its own as-of stamp, so a failure leaves one line and never hides the panel.
 * Maths in lossesFunds.ts.
 */
import { asOfStamp } from '../ui/dataHealth';
import { h } from '../ui/dom';
import { rangeTrack } from '../ui/viz';
import { dayLabel } from './bankStress';
import { drawFailed } from './bankStressView';
import { rounded, signed } from './conditions';
import { failed, link, older, raw, subBlock } from './fred';
import { cardLosses, cardLossesWords, fundsVsDeposits, fundsWords } from './lossesFunds';
import { HISTORY_SINCE } from './sahm';
import { quarterLabel } from './slackCards';

const oldest = (replies: unknown[]) => replies.slice(1).reduce<unknown>((a, b) => older(a, b), replies[0]);
const monthIndex = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

export function cardLossesBlock(): HTMLElement {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Loading bank credit card write-offs from FRED…'));
  const stamp = asOfStamp('fred', { source: 'FRED' });
  const el = subBlock('Card losses written off', 'cardChargeOffs', body, stamp.el);
  Promise.all([raw('CORCCACBS', HISTORY_SINCE), raw('DRCCLACBS', HISTORY_SINCE).catch(() => null)])
    .then(([co, late]) => {
      stamp.el.replaceWith(asOfStamp('fred', { reply: oldest([co.reply, late?.reply].filter(Boolean)), source: 'FRED' }).el);
      const x = cardLosses(co.data, late?.data ?? []);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no credit card charge-off readings right now.'));
        return;
      }
      const values = co.data.filter((p) => Number.isFinite(p.value)).map((p) => p.value);
      // each quarter is out about two months after it ends; warn a month after the next one is due (as the cards block)
      const lag = monthIndex(new Date().toISOString()) - monthIndex(x.quarter);
      body.replaceChildren(
        h('div', { class: 'md-head' }, h('b', { class: 'md-value num' }, `${x.rate.toFixed(2)}%`), h('span', { class: 'muted small' }, `of card balances written off (annual rate), ${quarterLabel(x.quarter)}`)),
        rangeTrack({
          low: Math.min(...values),
          high: Math.max(...values),
          value: x.rate,
          format: (v) => `${v.toFixed(2)}%`,
          title: `Lowest to highest quarter since ${x.since.slice(0, 4)}`,
          caption: 'Right is more written off. Lower is better.',
        }),
        h('p', { class: 'small' }, cardLossesWords(x, late != null)),
        lag > 8 ? h('p', { class: 'muted small' }, `The newest quarter is ${quarterLabel(x.quarter)}; a newer one should be out by now, so this copy may be old.`) : '',
        h(
          'p',
          { class: 'muted small' },
          'Source: FRED ',
          link('CORCCACBS', 'Charge-off rate on credit card loans, all commercial banks (Federal Reserve)', '%'),
          ' and ',
          link('DRCCLACBS', 'Delinquency rate on credit card loans, all commercial banks (Federal Reserve)', '%'),
          ' (quarterly, seasonally adjusted, out about two months after each quarter). Gross and Souleles (2002). A reading of the economy, not a market signal.',
        ),
      );
    })
    .catch(() => body.replaceChildren(failed(() => el, 'The card write-off rates', cardLossesBlock)));
  return el;
}

const pts1 = (v: number) => `${rounded(v, 1) > 0 ? '+' : ''}${signed(v, 1)} pts`;

export function fundsBody(): HTMLElement {
  const body = h('div', { class: 'md-body' }, h('p', { class: 'muted small' }, 'Loading money fund and bank deposit totals from FRED…'));
  Promise.all([raw('WRMFNS', HISTORY_SINCE), raw('DPSACBW027SBOG', HISTORY_SINCE)])
    .then(
      (v) => v,
      (err: Error) => Promise.reject(Object.assign(err, { fetch: true })),
    )
    .then(([funds, deposits]) => {
      const x = fundsVsDeposits(funds.data, deposits.data);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no week with both money fund and bank deposit totals right now.'));
        return;
      }
      body.replaceChildren(
        h(
          'div',
          { class: 'md-head' },
          h('b', { class: 'md-value num' }, x.gap == null ? '—' : pts1(x.gap)),
          // amber only when money funds are further ahead than in 9 of 10 weeks on record
          h('span', { class: `md-read${x.gap != null && x.gap > 0 && x.weeks > 0 && x.higher / x.weeks <= 0.1 ? ' tight' : ''}` }, x.gap == null ? 'No year to compare' : x.gap > 0 ? 'Funds growing faster' : x.gap < 0 ? 'Deposits growing faster' : 'Level'),
          h('span', { class: 'muted small' }, `money funds minus bank deposits’ growth over a year, week to ${dayLabel(x.week)}`),
        ),
        x.low != null && x.high != null && x.gap != null
          ? rangeTrack({
              low: x.low,
              high: x.high,
              value: x.gap,
              format: (v) => `${v > 0 ? '+' : ''}${signed(v, 1)}`,
              title: `Lowest to highest week since ${(x.since ?? x.week).slice(0, 4)}`,
              marks: [{ value: 0, label: 'Same pace' }],
              caption: 'Mark: both growing at the same pace. Right is cash moving toward money funds.',
            })
          : '',
        h('p', { class: 'small' }, fundsWords(x)),
        h(
          'p',
          { class: 'muted small' },
          asOfStamp('fred', { reply: oldest([funds.reply, deposits.reply]), source: 'FRED' }).el,
          ' ',
          link('WRMFNS', 'Retail money funds (Federal Reserve H.6)', 'bn $'),
          ' (weekly) and ',
          link('DPSACBW027SBOG', 'Deposits, all commercial banks (Federal Reserve H.8)', 'bn $'),
          ' (weekly, seasonally adjusted). Xiao (2020).',
        ),
      );
    })
    // a download failure offers Retry; a drawing error is logged and said as such
    .catch((err: Error) => body.replaceChildren(drawFailed(err, 'Money fund and deposit totals', () => body, fundsBody)));
  return body;
}
