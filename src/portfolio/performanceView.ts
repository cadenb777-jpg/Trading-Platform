/**
 * Account → Performance: one plain sentence first, the institutional figures one click away (calm design: simple by
 * default, depth on demand). Every number comes from helper performance.account; nothing is estimated here.
 */
import { engineRequest, helper, performanceReady } from '../data/schwab';
import { THEME } from '../ui/theme';
import { createLineChart } from '../ui/charts';
import { h } from '../ui/dom';
import { performanceRows, performanceSentence, topContributors, type PerformanceReport } from './performance';

const usd = (v: number) => (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function performancePanel(portfolioIds: string[]): HTMLElement {
  const body = h('div', { class: 'pf-body' }, h('p', { class: 'muted small' }, 'Working out how your holdings have done…'));
  const el = h('section', { class: 'panel pf-panel', 'aria-label': 'Performance' }, h('div', { class: 'panel-head' }, h('h3', {}, 'Performance')), body);
  if (!portfolioIds.length) {
    body.replaceChildren(h('p', { class: 'muted small' }, 'Sync Webull or import a statement to see how your accounts have done.'));
    return el;
  }
  if (!performanceReady()) {
    body.replaceChildren(h('p', { class: 'muted small' }, helper.isConnected ? 'Arrives with the next helper update (it installs by itself).' : 'Waiting for the helper on this computer.'));
    return el;
  }
  engineRequest<PerformanceReport>('performance.account', { portfolios: portfolioIds }, 90000).then(
    (r) => draw(r),
    (err) => body.replaceChildren(h('p', { class: 'muted small' }, `Performance unavailable: ${(err as Error).message}`)),
  );

  function draw(r: PerformanceReport) {
    if (r.empty) return void body.replaceChildren(h('p', { class: 'muted small' }, r.why ?? 'Not enough history yet.'));
    const chartBox = h('div', { class: 'pf-chart' });
    const { best, worst } = topContributors(r);
    const contribTable = (title: string, list: PerformanceReport['contributions']) =>
      list.length
        ? h(
            'div',
            {},
            h('h4', { class: 'pf-sub' }, title),
            h('table', { class: 'pf-table' }, h('tbody', {}, ...list.map((c) => h('tr', {}, h('td', { class: 'num' }, c.symbol), h('td', { class: `num ${c.gain >= 0 ? 'up' : 'down'}` }, usd(c.gain)))))),
          )
        : '';
    const details = h(
      'details',
      { class: 'pf-details' },
      h('summary', {}, 'Details: time- and money-weighted returns, largest fall, what added and what took away'),
      h('dl', { class: 'kv pf-kv' }, ...performanceRows(r).flatMap((row) => [h('dt', { title: row.tip }, row.label), h('dd', { class: 'num', title: row.tip }, row.value)])),
      chartBox,
      h('div', { class: 'pf-contrib' }, contribTable('Added the most', best), contribTable('Took away the most', worst)),
      h('p', { class: 'muted small' }, `${r.note} From ${r.sources.join(', ')}, ${r.from} to ${r.to}.${r.unpriced.length ? ` No prices for ${r.unpriced.join(', ')}, so left out.` : ''}`),
    );
    body.replaceChildren(h('p', { class: 'pf-sentence' }, performanceSentence(r)), details);
    // the chart draws only when it is first opened (it needs its width)
    details.addEventListener(
      'toggle',
      () => {
        if (!details.open || chartBox.childElementCount) return;
        const chart = createLineChart(chartBox, { height: 200, percent: true, title: 'Growth of your holdings vs SPY' });
        chart.set([
          { name: 'Your holdings', color: THEME.viz1, data: r.line.map(([time, g]) => ({ time, value: (g - 1) * 100 })) },
          ...(r.benchmark ? [{ name: 'SPY', color: THEME.viz2, data: r.benchmark.line.map(([time, g]) => ({ time, value: (g - 1) * 100 })) }] : []),
        ]);
      },
    );
  }
  return el;
}
