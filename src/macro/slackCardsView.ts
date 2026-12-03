/**
 * Macro → the Slack block (in Jobs market) and the cards block (in Growth this quarter). Each loads on its own with its
 * own as-of stamp and Retry, so a failure leaves one line and never hides its panel's main reading. FRED through
 * macro.series raw with the full history (HISTORY_SINCE; older helpers send 2006 onwards, which the words then say).
 * Maths in slackCards.ts.
 */
import { asOfStamp } from '../ui/dataHealth';
import { h } from '../ui/dom';
import { rangeTrack } from '../ui/viz';
import { signed } from './conditions';
import { monthLabel } from './expectations';
import { failed, link, older, raw, subBlock } from './fred';
import { HISTORY_SINCE } from './sahm';
import { cardRates, cardWords, quarterLabel, quarterOf, slack, slackWords } from './slackCards';

const oldest = (replies: unknown[]) => replies.slice(1).reduce<unknown>((a, b) => older(a, b), replies[0]);
const monthIndex = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

export function slackBlock(): HTMLElement {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Loading the unemployment rate and CBO’s natural rate from FRED…'));
  const stamp = asOfStamp('fred', { source: 'FRED' });
  const el = subBlock('Unemployment against its natural rate', 'laborSlack', body, stamp.el);
  Promise.all([raw('UNRATE', HISTORY_SINCE), raw('NROU', HISTORY_SINCE)])
    .then(([u, n]) => {
      stamp.el.replaceWith(asOfStamp('fred', { reply: oldest([u.reply, n.reply]), source: 'FRED' }).el);
      const x = slack(u.data, n.data);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no month with both the unemployment rate and CBO’s estimate.'));
        return;
      }
      // every month's gap against its own quarter, for the range track (the newest quarters are CBO projections)
      const nq = new Map(n.data.map((p) => [p.time.slice(0, 7), p.value]));
      const gaps = u.data.filter((p) => nq.has(quarterOf(p.time))).map((p) => p.value - nq.get(quarterOf(p.time))!);
      body.replaceChildren(
        h(
          'div',
          { class: 'md-head' },
          h('b', { class: 'md-value num' }, `${x.gap > 0 ? '+' : ''}${signed(x.gap, 1)} pts`),
          h('span', { class: `md-read${x.gap < 0 ? ' tight' : ''}` }, x.gap < 0 ? 'Tight' : x.gap > 0 ? 'Slack' : 'At the natural rate'),
          h('span', { class: 'muted small' }, `unemployment against CBO’s natural rate, ${monthLabel(x.month)}`),
        ),
        rangeTrack({
          low: Math.min(...gaps),
          high: Math.max(...gaps),
          value: x.gap,
          format: (v) => `${v > 0 ? '+' : ''}${signed(v, 1)}`,
          title: `Tightest to slackest month since ${x.since.slice(0, 4)}`,
          marks: [{ value: 0, label: 'Natural rate' }],
          caption: 'Mark: zero, unemployment at the natural rate. Left is tighter.',
        }),
        h('p', { class: 'small' }, slackWords(x)),
        h(
          'p',
          { class: 'muted small' },
          'Source: FRED ',
          link('UNRATE', 'Unemployment rate (BLS)', '%'),
          ' (monthly) and ',
          link('NROU', 'Noncyclical rate of unemployment (CBO)', '%'),
          ` (quarterly; each month against its own quarter; history from ${x.since.slice(0, 4)}). Staiger, Stock and Watson (1997). A reading of the economy, not a market signal.`,
        ),
      );
    })
    .catch(() => body.replaceChildren(failed(() => el, 'The unemployment gap', slackBlock)));
  return el;
}

export function cardBlock(): HTMLElement {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Loading bank delinquency rates from FRED…'));
  const stamp = asOfStamp('fred', { source: 'FRED' });
  const el = subBlock('Households behind on their cards', 'cardDelinquency', body, stamp.el);
  Promise.all([raw('DRCCLACBS', HISTORY_SINCE), raw('DRCLACBS', HISTORY_SINCE).catch(() => null), raw('USREC', HISTORY_SINCE).catch(() => null)])
    .then(([card, consumer, usrec]) => {
      stamp.el.replaceWith(asOfStamp('fred', { reply: oldest([card.reply, consumer?.reply, usrec?.reply].filter(Boolean)), source: 'FRED' }).el);
      const x = cardRates(card.data, consumer?.data ?? [], usrec?.data ?? []);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no credit card delinquency readings right now.'));
        return;
      }
      const values = card.data.map((p) => p.value);
      // the quarter is reported about two months after it ends: say so when the newest one is older than that
      const lag = monthIndex(new Date().toISOString()) - monthIndex(x.quarter);
      // a quarter starting in July ends in September and is out by about late February (7 months on)
      body.replaceChildren(
        h('div', { class: 'md-head' }, h('b', { class: 'md-value num' }, `${x.card.toFixed(2)}%`), h('span', { class: 'muted small' }, `of card balances 30+ days late, ${quarterLabel(x.quarter)}`)),
        rangeTrack({
          low: Math.min(...values),
          high: Math.max(...values),
          value: x.card,
          format: (v) => `${v.toFixed(2)}%`,
          title: `Lowest to highest quarter since ${x.since.slice(0, 4)}`,
          caption: 'Right is more households behind. Lower is better.',
        }),
        h('p', { class: 'small' }, cardWords(x, usrec != null)),
        consumer == null ? h('p', { class: 'muted small' }, 'All consumer loans (DRCLACBS) couldn’t be loaded right now.') : '',
        lag > 8 ? h('p', { class: 'muted small' }, `The newest quarter is ${quarterLabel(x.quarter)}; a newer one should be out by now, so this copy may be old.`) : '',
        h(
          'p',
          { class: 'muted small' },
          'Source: FRED ',
          link('DRCCLACBS', 'Delinquency rate on credit card loans, all commercial banks (Federal Reserve)', '%'),
          ', ',
          link('DRCLACBS', 'Delinquency rate on consumer loans, all commercial banks (Federal Reserve)', '%'),
          ' (quarterly, seasonally adjusted, out about two months after each quarter) and ',
          link('USREC', 'NBER recession months', 'pts'),
          '. Mian and Sufi (2010). A reading of the economy, not a market signal.',
        ),
      );
    })
    .catch(() => body.replaceChildren(failed(() => el, 'The card delinquency rates', cardBlock)));
  return el;
}
