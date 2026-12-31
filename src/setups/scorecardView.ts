/**
 * Setups page: the live scorecard (every setup shown, followed to its result) and "your account, simulated" (a
 * strategy's backtest trades replayed through one account of your size). One plain sentence each by default; the
 * tables, chart and settings one click away. Numbers come only from the helper (setups.scorecard / setups.account).
 */
import { engineRequest, helper, scorecardReady } from '../data/schwab';
import { createLineChart } from '../ui/charts';
import { h } from '../ui/dom';
import { THEME } from '../ui/theme';
import { fmtR, fmtWin, scorecardSentence, simSentence, skippedText, stateText, stressSentence, uniqueTimes, type ScorecardReply, type SimReply } from './scorecard';

const SIM_PREFS_STORE = 'tp-setups-sim';
const tierLabel = { A: 'A setups', B: 'B setups', C: 'C setups' } as const;

function readSim(): { account: number; riskPct: number; maxOpen: number } {
  try {
    const v = JSON.parse(localStorage.getItem(SIM_PREFS_STORE) ?? 'null');
    if (v && v.account > 0) return v;
  } catch {
    /* per-viewer convenience only */
  }
  return { account: 10000, riskPct: 0.5, maxOpen: 5 };
}
function saveSim(v: { account: number; riskPct: number; maxOpen: number }) {
  try {
    localStorage.setItem(SIM_PREFS_STORE, JSON.stringify(v));
  } catch {
    /* per-viewer convenience only */
  }
}

const notReady = () => h('p', { class: 'muted small' }, helper.isConnected ? 'Arrives with the next helper update (it installs by itself).' : 'Waiting for the helper on this computer.');

/** The live scorecard panel. `horizon` = the time frame shown on the page. `refresh()` re-reads it in place after a
 * new scan (the Details fold stays as you left it, and the old figures stay up until the new ones arrive). */
export function scorecardPanel(horizon: string): { el: HTMLElement; refresh: () => void } {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Reading the scorecard…'));
  const el = h('section', { class: 'panel sc-panel', 'aria-label': 'Live scorecard' }, h('div', { class: 'panel-head' }, h('h3', {}, 'Live scorecard')), body);
  let drawn = false;
  let asked = 0;
  function load() {
    if (!scorecardReady()) return void body.replaceChildren(notReady());
    const mine = ++asked;
    engineRequest<ScorecardReply>('setups.scorecard', { horizon }, 20000).then(
      (r) => mine === asked && draw(r),
      (err) => {
        if (mine === asked && !drawn) body.replaceChildren(h('p', { class: 'muted small' }, `Scorecard unavailable: ${(err as Error).message}`));
      },
    );
  }
  load();
  function draw(r: ScorecardReply) {
    const wasOpen = body.querySelector<HTMLDetailsElement>('details.sc-details')?.open ?? false;
    drawn = true;
    const s = r.summary;
    const tierRows = (['A', 'B', 'C'] as const).map((t) => {
      const x = s.tiers[t];
      return h('tr', {}, h('td', {}, tierLabel[t]), ...[x.shown, x.triggered, x.closed].map((v) => h('td', { class: 'num' }, String(v))), h('td', { class: 'num' }, fmtWin(x.winRate)), h('td', { class: `num ${(x.avgR ?? 0) >= 0 ? '' : 'down'}` }, fmtR(x.avgR)), h('td', { class: 'num muted' }, fmtR(x.expectedR)));
    });
    const table = h(
      'table',
      { class: 'sc-table' },
      h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', { class: 'num', title: 'Shown before the trade began' }, 'Shown'), h('th', { class: 'num', title: 'The entry price was reached' }, 'Triggered'), h('th', { class: 'num' }, 'Finished'), h('th', { class: 'num' }, 'Won'), h('th', { class: 'num', title: 'Average result in R (multiples of the amount risked), after costs' }, 'Avg R'), h('th', { class: 'num', title: 'What the backtest said to expect when each was shown' }, 'Expected'))),
      h('tbody', {}, ...tierRows),
    );
    const strategies = s.strategies.length
      ? h(
          'table',
          { class: 'sc-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Strategy'), h('th', { class: 'num' }, 'Shown'), h('th', { class: 'num' }, 'Finished'), h('th', { class: 'num' }, 'Won'), h('th', { class: 'num' }, 'Avg R'), h('th', { class: 'num' }, 'Expected'))),
          h('tbody', {}, ...s.strategies.map((x) => h('tr', {}, h('td', {}, `${x.name} ${x.direction > 0 ? 'buys' : 'sells'}`), h('td', { class: 'num' }, String(x.shown)), h('td', { class: 'num' }, String(x.closed)), h('td', { class: 'num' }, fmtWin(x.winRate)), h('td', { class: 'num' }, fmtR(x.avgR)), h('td', { class: 'num muted' }, fmtR(x.expectedR))))),
        )
      : '';
    const recent = r.recent.slice(0, 40);
    const list = recent.length
      ? h(
          'table',
          { class: 'sc-table sc-recent' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Shown'), h('th', {}, 'Stock'), h('th', {}, 'Setup'), h('th', {}, 'Grade'), h('th', {}, 'What happened'))),
          h('tbody', {}, ...recent.map((x) => h('tr', { class: x.late ? 'sc-late' : '' }, h('td', { class: 'num' }, new Date(x.shownAt * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })), h('td', { class: 'num', 'data-ticker': x.symbol }, x.symbol), h('td', {}, `${x.strategyName} ${x.direction > 0 ? 'buy' : 'sell'}`), h('td', {}, x.tier), h('td', {}, x.late ? `${stateText(x)} (shown after it began: not counted)` : stateText(x))))),
        )
      : '';
    body.replaceChildren(
      h('p', { class: 'sc-sentence' }, scorecardSentence(s)),
      h(
        'details',
        { class: 'sc-details', open: wasOpen },
        h('summary', {}, 'Details: by grade, by strategy, and every setup shown'),
        table,
        strategies,
        list,
        h('p', { class: 'muted small' }, `Each setup is written down the first time it is shown, with its grade and plan, and never changed. Its result comes from the same rules as the backtest (entry, stop, target, time limit, costs of ${'0.1%'} a round trip). Setups first seen after their trade began (${s.late}) are listed but not counted. A row needs ${s.minJudge} finished trades before it can be judged.`),
      ),
    );
  }
  return { el, refresh: load };
}

/** "Your account, simulated": pick a strategy side, your size and risk; see the result against holding QQQ. */
export function accountSimPanel(horizon: string, strategies: { key: string; name: string; sides: ('long' | 'short')[] }[]): HTMLElement {
  const prefs = readSim();
  const body = h('div', {});
  const el = h('section', { class: 'panel sim-panel', 'aria-label': 'Your account, simulated' }, h('div', { class: 'panel-head' }, h('h3', {}, 'Your account, simulated')), body);
  if (!scorecardReady()) return body.replaceChildren(notReady()), el;
  if (!strategies.length) return body.replaceChildren(h('p', { class: 'muted small' }, 'The strategies appear once this time frame has been scanned.')), el;
  const choices = strategies.flatMap((s) => s.sides.map((side) => ({ value: `${s.key}|${side}`, label: `${s.name} ${side === 'long' ? 'buys' : 'sells'}` })));
  const pick = h('select', { class: 'input', 'aria-label': 'Strategy' }, ...choices.map((c) => h('option', { value: c.value }, c.label))) as HTMLSelectElement;
  const num = (label: string, value: number, attrs: Record<string, string | number>) => {
    const input = h('input', { class: 'input', type: 'number', value: String(value), 'aria-label': label, ...attrs }) as HTMLInputElement;
    return { input, el: h('label', { class: 'sim-field' }, h('span', { class: 'muted small' }, label), input) };
  };
  const account = num('Account ($)', prefs.account, { min: 100, step: 100 });
  const risk = num('Risk a trade (%)', prefs.riskPct, { min: 0.05, max: 5, step: 0.05 });
  const open = num('Open trades at once', prefs.maxOpen, { min: 1, max: 50, step: 1 });
  const out = h('div', { class: 'sim-out' }, h('p', { class: 'muted small' }, 'Pick a strategy and press Run.'));
  const run = h('button', { type: 'button', class: 'btn primary', onclick: () => void go() }, 'Run') as HTMLButtonElement;
  body.replaceChildren(h('div', { class: 'sim-form' }, h('label', { class: 'sim-field' }, h('span', { class: 'muted small' }, 'Strategy'), pick), account.el, risk.el, open.el, run), out);

  async function go() {
    const [strategy, side] = pick.value.split('|');
    const v = { account: Number(account.input.value), riskPct: Number(risk.input.value), maxOpen: Math.round(Number(open.input.value)) };
    saveSim(v);
    run.disabled = true;
    out.replaceChildren(h('p', { class: 'muted small' }, 'Replaying every backtest trade through your account…'));
    try {
      const r = await engineRequest<SimReply>('setups.account', { horizon, strategy, side, account: v.account, riskPct: v.riskPct, maxOpen: v.maxOpen }, 60000);
      draw(r);
    } catch (err) {
      out.replaceChildren(h('p', { class: 'muted small' }, `Couldn’t run it: ${(err as Error).message}`));
    } finally {
      run.disabled = false;
    }
  }
  function draw(r: SimReply) {
    const chartBox = h('div', { class: 'sim-chart' });
    out.replaceChildren(
      h('p', { class: 'sim-sentence' }, simSentence(r)),
      h('p', { class: 'small' }, stressSentence(r)),
      h('p', { class: 'muted small' }, [skippedText(r), `${r.result.taken} of ${r.trades} backtest trades taken; money in trades ${r.result.exposure != null ? `${Math.round(r.result.exposure * 100)}%` : '—'} of the time on average. Results are the backtest’s, after costs (0.1% a round trip); QQQ is price only (its dividends add about 0.6% a year). A past record, not a promise.`].filter(Boolean).join(' ')),
      chartBox,
    );
    const chart = createLineChart(chartBox, { height: 220, format: (x) => '$' + Math.round(x).toLocaleString('en-US'), title: `${r.name}: your account vs holding QQQ` });
    chart.set([
      { name: 'Your account', color: THEME.viz1, data: uniqueTimes(r.result.curve).map(([t, v]) => ({ time: t, value: v })) },
      ...(r.qqq ? [{ name: 'Holding QQQ', color: THEME.viz2, data: uniqueTimes(r.qqq.curve).map(([t, v]) => ({ time: t, value: v })) }] : []),
    ]);
  }
  return el;
}
