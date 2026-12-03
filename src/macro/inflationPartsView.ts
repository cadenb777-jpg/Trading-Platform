/**
 * Macro → Inflation expected: the "What the 10-year yield is made of" and "Households against markets" blocks. Each
 * loads on its own with its own as-of stamp, so a failure leaves one line and never hides the panel's curve. FRED
 * through macro.series raw (daily yields from 2006, as the helper keeps them; the household record asks for the full
 * history, helper 105, and older helpers send 2006 onwards, which the words then say). Maths in inflationParts.ts.
 */
import { asOfStamp } from '../ui/dataHealth';
import { h } from '../ui/dom';
import { rateBars } from '../research/panelBlock';
import { signed } from './conditions';
import { failed, link, older, raw, subBlock } from './fred';
import { householdWords, households, makeup, makeupWords, stackParts, type Makeup } from './inflationParts';
import { monthLabel } from './expectations';
import { HISTORY_SINCE } from './sahm';

const pc2 = (v: number) => `${signed(v, 2)}%`;
const oldest = (replies: unknown[]) => replies.slice(1).reduce<unknown>((a, b) => older(a, b), replies[0]);

/** The yield's parts end to end on one scale, the yield marked where they end and the TIPS yield marked for the real
 * rate to be read against. A negative part runs back over the one before it (hatched). */
function partsBar(x: Makeup): HTMLElement {
  const parts = [
    { label: 'Expected real rate', value: x.real, cls: 'real' },
    { label: 'Expected inflation', value: x.expected, cls: 'inf' },
    { label: 'Premium and the rest', value: x.rest, cls: 'rest' },
  ];
  const s = stackParts(parts);
  const lo = Math.min(s.lo, x.tips?.value ?? 0);
  const hi = Math.max(s.hi, x.nominal, x.tips?.value ?? 0);
  const at = (v: number) => (((v - lo) / (hi - lo || 1)) * 100).toFixed(2);
  const label = `${parts.map((p) => `${p.label} ${pc2(p.value)}`).join(', ')}; 10-year Treasury yield ${pc2(x.nominal)}${x.tips ? `; 10-year TIPS yield ${pc2(x.tips.value)}` : ''}`;
  return h(
    'figure',
    { class: 'viz yp-fig' },
    h(
      'div',
      { class: 'yp-track', role: 'img', 'aria-label': label },
      ...s.segs.map((g, i) => {
        const from = Math.min(g.from, g.to);
        const width = Math.abs(g.to - g.from);
        return h('span', {
          class: `yp-seg ${parts[i].cls}${g.value < 0 ? ' neg' : ''}`,
          title: `${g.label}: ${pc2(g.value)}`,
          style: `left:${at(from)}%;width:${((width / (hi - lo || 1)) * 100).toFixed(2)}%`,
        });
      }),
      lo < 0 ? h('span', { class: 'yp-zero', style: `left:${at(0)}%`, title: 'zero' }) : '',
      h('span', { class: 'yp-mark yield', style: `left:${at(x.nominal)}%`, title: `10-year Treasury yield ${pc2(x.nominal)}` }),
      x.tips ? h('span', { class: 'yp-mark tips', style: `left:${at(x.tips.value)}%`, title: `10-year TIPS yield ${pc2(x.tips.value)}` }) : '',
    ),
    h(
      'ul',
      { class: 'yp-legend small' },
      ...parts.map((p) => h('li', {}, h('i', { class: `yp-key ${p.cls}${p.value < 0 ? ' neg' : ''}` }), h('span', {}, p.label), h('b', { class: 'num' }, pc2(p.value)))),
      h('li', {}, h('i', { class: 'yp-key line yield' }), h('span', {}, 'Treasury yield'), h('b', { class: 'num' }, pc2(x.nominal))),
      x.tips ? h('li', {}, h('i', { class: 'yp-key line tips' }), h('span', {}, 'TIPS yield'), h('b', { class: 'num' }, pc2(x.tips.value))) : '',
    ),
  );
}

export function yieldBlock(): HTMLElement {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Loading the Cleveland Fed’s real rates and the 10-year yields from FRED…'));
  const stamp = asOfStamp('fred', { source: 'FRED' });
  const el = subBlock('What the 10-year yield is made of', 'yieldParts', body, stamp.el);
  // the yields and the model's two parts are needed; the TIPS yield and the 1-year real rate only add lines
  Promise.all([raw('REAINTRATREARAT10Y'), raw('EXPINF10YR'), raw('DGS10'), raw('DFII10').catch(() => null), raw('REAINTRATREARAT1YE').catch(() => null)])
    .then(([real, exp, yld, tips, real1]) => {
      stamp.el.replaceWith(asOfStamp('fred', { reply: oldest([real.reply, exp.reply, yld.reply, tips?.reply, real1?.reply].filter(Boolean)), source: 'FRED' }).el);
      const x = makeup(real.data, exp.data, yld.data, tips?.data ?? [], real1?.data ?? []);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no month with the model’s parts and a 10-year yield from the month before.'));
        return;
      }
      body.replaceChildren(
        partsBar(x),
        h('p', { class: 'small' }, makeupWords(x)),
        tips == null ? h('p', { class: 'muted small' }, 'The 10-year TIPS yield (DFII10) couldn’t be loaded right now, so there is no TIPS comparison.') : '',
        h(
          'p',
          { class: 'muted small' },
          'Source: FRED ',
          link('REAINTRATREARAT10Y', '10-year expected real rate (Cleveland Fed)', '%'),
          ', ',
          link('EXPINF10YR', 'Expected inflation, 10 years (Cleveland Fed)', '%'),
          ', ',
          link('REAINTRATREARAT1YE', '1-year expected real rate (Cleveland Fed)', '%'),
          ' (monthly) and ',
          link('DGS10', '10-year Treasury yield', '%'),
          ', ',
          link('DFII10', '10-year TIPS yield', '%'),
          ` (daily; history from ${x.history.since.slice(0, 4)}). The rest is the 10-year yield minus the two parts: the model’s inflation risk premium, plus the gap between its zero-coupon yield and this par yield, plus what it doesn’t fit. Haubrich, Pennacchi and Ritchken (2012); D’Amico, Kim and Wei (2018). A reading, not a signal.`,
        ),
      );
    })
    .catch(() => body.replaceChildren(failed(() => el, 'The 10-year yield’s parts', yieldBlock)));
  return el;
}

export function householdBlock(): HTMLElement {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Loading the University of Michigan survey and the CPI from FRED…'));
  const stamp = asOfStamp('fred', { source: 'FRED' });
  const el = subBlock('Households against markets', 'householdInflation', body, stamp.el);
  Promise.all([raw('MICH', HISTORY_SINCE), raw('EXPINF1YR', HISTORY_SINCE), raw('CPIAUCSL', HISTORY_SINCE).catch(() => null)])
    .then(([mich, model, cpi]) => {
      stamp.el.replaceWith(asOfStamp('fred', { reply: oldest([mich.reply, model.reply, cpi?.reply].filter(Boolean)), source: 'FRED' }).el);
      const x = households(mich.data, model.data, cpi?.data ?? []);
      if (!x) {
        body.replaceChildren(h('p', { class: 'muted small' }, 'FRED sent no month with both the survey and the model’s 1-year estimate.'));
        return;
      }
      const rows = [
        // rateBars takes fractions (0.047 = 4.7%)
        { label: 'Households', rate: x.survey / 100, kind: 'one' as const },
        { label: 'Model', rate: x.model / 100, kind: 'two' as const },
        ...(x.cpi != null ? [{ label: 'CPI, past year', rate: x.cpi / 100, kind: 'base' as const }] : []),
      ];
      body.replaceChildren(
        h(
          'div',
          { class: 'md-head' },
          h('b', { class: 'md-value num' }, `${signed(Math.abs(x.gap), 1)} pts`),
          h('span', { class: 'muted small' }, `${x.gap === 0 ? 'between households and the model' : x.gap > 0 ? 'households above the model' : 'households below the model'}, ${monthLabel(x.month)}`),
        ),
        h('div', { class: 'hh-bars' }, rateBars(rows, `Expected inflation over the next year, ${monthLabel(x.month)}`)),
        h('p', { class: 'small' }, householdWords(x)),
        cpi == null ? h('p', { class: 'muted small' }, 'The CPI (CPIAUCSL) couldn’t be loaded right now, so there is no actual inflation or record.') : '',
        h(
          'p',
          { class: 'muted small' },
          'Source: FRED ',
          link('MICH', 'Expected inflation, next 12 months (University of Michigan Surveys of Consumers)', '%'),
          ' (median answer; FRED shows it a month late by agreement with the University of Michigan), ',
          link('EXPINF1YR', 'Expected inflation, 1 year (Cleveland Fed)', '%'),
          ' and ',
          link('CPIAUCSL', 'Consumer price index', 'index'),
          ', monthly. Coibion and Gorodnichenko (2015). A reading, not a signal.',
        ),
      );
    })
    .catch(() => body.replaceChildren(failed(() => el, 'The household survey', householdBlock)));
  return el;
}
