/**
 * Setups: the scanner's own page. Pick a time frame (short swing on hourly bars, swing on daily bars, position on
 * weekly bars); see the evidence behind each strategy (pooled backtest, 1,000-run random-entry test, Monte Carlo,
 * and the COT + z-score edge study); browse every setup across the most traded Nasdaq stocks in a sortable list; and open one to get its
 * live entry status, a chart with the entry, stop and target, and the step-by-step trade guide. Watched setups
 * follow the live price and alert when it is time to enter (or too late to chase). With helper 32+ the entry alerts
 * also run in the helper (engine/alerts.py), so they reach the phone with this tab closed.
 */
import { accountSimPanel, scorecardPanel } from '../setups/scorecardView';
import { CandlestickSeries, ColorType, LineStyle, createChart, type IChartApi, type ISeriesApi } from 'lightweight-charts';
import { subscribeQuote } from '../data/quotes';
import { engineRequest, helper, journalReady, schwab } from '../data/schwab';
import { strategyRecord, type BreakdownRow, type Trade } from '../journal/stats';
import type { MarketRef } from '../data/quotes';
import { entryZone, isLive, isOver, type Zone } from '../home/entryZone';
import { takeProfit, type SideRecord, type Setup, type StrategyInfo } from '../home/setupsPanel';
import { canTrade, tradeBlock, tradeGuideBody, tradeSetup } from '../home/tradeGuide';
import type { Timeframe } from '../types';
import { pageFrame, pct as fmtPct } from '../ui/charts';
import { activatable, formatPrice, h, timeAgo, toast } from '../ui/dom';
import { deleteHelperAlert, helperAlertsAvailable, listHelperAlerts, saveHelperAlert } from '../ui/alerts';
import { infoTip, termLabel } from '../ui/glossary';
import { withTableTools } from '../ui/tableTools';
import { THEME, chartThemeOptions, followTheme } from '../ui/theme';
import { tickerAttr } from '../ui/tickerCard';
import { isStockSymbol, linkPanel, links } from '../ui/linkGroups';

type Horizon = 'short' | 'swing' | 'position';
type StrategyKey = 'weekly_swing' | 'mean_reversion' | 'breakout';

/** The COT edge study (helper v21): 2 index lengths x 3 thresholds, weeks shuffled, Holm-corrected. */
interface EdgeStudy {
  events: number;
  passed: boolean;
  chosen: { weeks: number; hi: number; lo: number; sign: number } | null;
  variants: { weeks: number; hi: number; lo: number; pAdjusted: number; groups: Record<string, { n: number; avg: number; win: number }>; test: { gap: number; p: number; runs: number; verdict: string } | null }[];
}

interface RuleRow { id: string; label: string; trades: number; effectiveTrades: number; expectancy: number | null; p: number | null; excess: number | null; survives: boolean }
interface RuleTests {
  source: string;
  ran?: number;
  stocks: number;
  bars: number;
  agrees?: boolean;
  questions: Record<string, { title: string; note?: string; sides: Record<string, { rows: RuleRow[]; winner: string; anySurvives: boolean }> }>;
}

interface HorizonResult {
  scanned: number;
  updated: number;
  strategies: Record<StrategyKey, StrategyInfo>;
  setups: Setup[];
  filteredOut: { symbol: string }[];
  edge?: EdgeStudy | null;
  error?: string;
  lab?: LabResult | null;
  labRunning?: boolean;
  ruleTests?: RuleTests | null;
  rulesRunning?: boolean;
  /** Hourly time frame: days of hourly history kept so far, and the 2 years needed before hourly A grades. */
  historyDays?: number | null;
  fullHistoryDays?: number | null;
}

interface LabResult {
  tried: number;
  trainShare: number;
  forward: number;
  validated: number;
  folds?: number;
  embargo?: number;
  pbo?: number | null;
  effectiveTrials?: number;
  graveyard?: number | null;
  ran?: number;
  minForward?: number;
  survivors?: { id: string; name: string; description: string; firstShownDate: string }[];
  results?: { id: string; name: string; description: string; direction: number; validated: boolean; p: number; pAdjusted: number;
    theory?: string; folds?: number; dsr?: number | null; rejected?: string[];
    train: { trades: number; expectancy: number | null; tStat: number | null }; test: { trades: number; expectancy: number | null; winRate: number | null; tStat: number | null } }[];
}

interface Scan {
  updated: number;
  session: string;
  scanned: number;
  partial?: boolean;
  /** The last saved scan, shown at once after a helper restart while a fresh one runs. */
  stale?: boolean;
  /** No scan finished yet (the first one after installing takes a few minutes). */
  loading?: boolean;
  error?: string | null;
  scanning?: boolean;
  nextScan?: number | null;
  regime: { qqqWeekly: number | null; qqqWeek: number | null; above50: number | null; vix: number | null; ndxCot: number | null; qqqAbove200?: number | null };
  alpaca?: boolean;
  horizons?: Partial<Record<Horizon, HorizonResult>>;
  horizonInfo?: Record<Horizon, { label: string; hold: string; bar: string; unit: string; higher: string }>;
  skipped?: { symbol: string; reason: string }[];
}

const HORIZONS: { key: Horizon; label: string; hold: string; tf: Timeframe; bars: string }[] = [
  { key: 'short', label: 'Short swing', hold: '1-3 days', tf: '1h', bars: 'hourly bars, 200-day trend filter' },
  { key: 'swing', label: 'Swing', hold: 'about 1 week', tf: '1D', bars: 'daily bars, 200-day trend filter' },
  { key: 'position', label: 'Position', hold: '2-8 weeks', tf: '1W', bars: 'weekly bars, 40-week trend filter' },
];
const STRATEGY_LABEL: Record<StrategyKey, string> = { weekly_swing: 'Pullback', mean_reversion: 'Mean reversion', breakout: '52-week-high breakout' };
const REFRESH_MS = 60_000;
let soon: ReturnType<typeof setTimeout> | undefined;
const WATCH_KEY = 'tp-setups-watch';
const PREFS_KEY = 'tp-setups-prefs';
const pct = (v: number | null | undefined, d = 1) => fmtPct(v, d);
const usd = (v: number | null | undefined) => (v == null ? '—' : `$${formatPrice(v)}`);
const idOf = (s: Setup) => `${s.horizon ?? 'swing'}:${s.strategy}:${s.symbol}:${s.signalDate}`;

function load<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private window: not remembered */
  }
}

/** A short beep for alerts (no sound file needed). */
function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.18);
  } catch {
    /* no audio */
  }
}

/** A plain label for how much the backtest says about a strategy. */
function evidenceStrength(st: SideRecord): { label: string; tone: 'up' | 'down' | 'warn' | ''; plain: string } {
  const s = st.stats;
  if (!s.trades) return { label: 'no trades yet', tone: '', plain: 'Its rules never triggered in the history available, so there is nothing to judge yet.' };
  if ((s.expectancy ?? 0) <= 0) return { label: 'loses money', tone: 'down', plain: `Its ${s.trades} past trades lost money on average after costs, so its signals are never graded above C here.` };
  const t = s.tStat ?? 0;
  const p = st.randomEntry?.pAdjusted ?? st.randomEntry?.p ?? 1;
  const robust = !st.robust || (st.robust.costs && st.robust.halves);
  if (t >= 3 && p <= 0.05 && robust) return { label: 'strong evidence', tone: 'up', plain: `Made money after costs over ${s.trades} trades and clearly beat random entries, even after correcting for every strategy tested. Its A setups are the ones to take.` };
  if (t >= 2 && p <= 0.1 && robust) return { label: 'good evidence', tone: 'up', plain: `Made money after costs over ${s.trades} trades and beat random entries after the correction for many tests, though not by a wide margin.` };
  return { label: 'weak evidence', tone: 'warn', plain: `Made money after costs over ${s.trades} trades, but not clearly more than luck would${robust ? '' : ', and it fails the double-cost or two-halves check'}. Treat its setups as B at best.` };
}

/** "≤5 days", "≤21 hrs", "≤6 wks". */
function holdShort(s: Setup) {
  const n = s.plan.maxHold;
  const u = s.unit ?? 'day';
  return `≤${n} ${u === 'hour' ? 'hrs' : u === 'week' ? 'wks' : 'days'}`;
}

/** How to use the page every trading day, step by step. */
function dailyRoutine() {
  const step = (when: string, ...what: (Node | string)[]) => h('li', {}, h('b', {}, when), ' ', ...what);
  return h(
    'details',
    { class: 'sp-fold' },
    h('summary', {}, 'How to use this every day (5 minutes)'),
    h(
      'ol',
      { class: 'sp-routine small' },
      step('Before the open (around 9:00 AM New York).', 'Pick a time frame: Swing for trades lasting about a week, Short swing for 1-3 days, Position for weeks. Look at "trades worth a look". Click one to read its summary and steps.'),
      step('Decide and size it.', 'Only A (normal size) and B (half size). Use the "How much to buy" calculator: risk about 0.5% of your account per trade. Star ☆ the ones you want, or tick "Alert me on A & B entries".'),
      step('Place the orders at your broker.', 'For a "buy above" entry use a buy-stop order at the entry price, with a stop-loss at the stop price (many brokers let you attach both at once as a bracket order, with the target as the take-profit). This platform never places orders.'),
      step('During the day.', 'You\'ll get an alert when price gets close to or reaches an entry (with the helper running, also on your phone with the tab closed: set it up in Settings). If it says "Too far to chase", don\'t buy: wait for a pullback or skip it.'),
      step('Managing an open trade.', 'Keep the stop where it is and follow the exit in the setup\'s guide (pullbacks: stop to break-even once up by the risk, then the target or the "Out by" date; breakouts: trail the stop, no fixed target).'),
      step('After 4 PM.', 'New setups appear (marked New) once the day\'s bar closes. Repeat tomorrow. Hourly setups appear through the day; weekly ones after Friday\'s close.'),
    ),
  );
}

export function createSetupsPage(onOpenChart: (ref: MarketRef) => void) {
  const prefs = load(PREFS_KEY, { horizon: 'swing' as Horizon, strategy: 'all' as StrategyKey | 'all', grade: 'ab' as 'ab' | 'all', side: 'all' as 'all' | 'buy' | 'sell', sort: 'grade' as 'grade' | 'rr' | 'mc' | 'new', autoAlert: true });
  let data: Scan | null = null;
  /** The owner's own journal record per strategy name (beside the scanner's paper record), once read. */
  let own: Map<string, BreakdownRow> | null = null;
  let selected: string | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  const watched = new Set<string>(load<string[]>(WATCH_KEY, []));
  const prices = new Map<string, number>();
  const zones = new Map<string, Zone>();
  const quoteStops = new Map<string, () => void>();
  const alerts: { at: number; text: string; tone: string }[] = [];
  /** True when the helper runs the entry alerts too (works with this tab closed; it sends the notification). */
  let helperOn = false;

  const status = h('div', { class: 'sp-status muted small' });
  const horizonTabs = h('div', { class: 'segmented sp-horizons' }, ...HORIZONS.map((x) => h('button', { 'data-h': x.key, onclick: () => setPref('horizon', x.key) }, h('b', {}, x.label), h('span', { class: 'muted tiny' }, ` ${x.hold}`))));
  const notifyBtn = h('button', { class: 'btn', title: 'Let the platform show desktop notifications for entry alerts', onclick: askNotify }, 'Enable alerts');
  const frame = pageFrame('Setups', 'Trade setups across the most traded Nasdaq stocks on three time frames. Every result is after costs and tested against 1,000 random entries.', [horizonTabs, notifyBtn]);
  frame.functions(
    [
      { label: 'Scan now', icon: 'refresh', title: 'Scan again now', run: () => refresh(true) },
      { label: 'Report card', title: 'How each strategy has done, and whether COT helps', run: () => ((evidence.open = true), evidence.scrollIntoView({ block: 'start' })) },
      { label: 'Lab and rule tests', title: 'The strategy lab and the rule tests on your data', run: () => ((research.open = true), research.scrollIntoView({ block: 'start' })) },
      { label: 'Backtest', icon: 'backtest', title: 'Test your own rules on history', run: () => (location.hash = '#backtest') },
    ],
    ['strategy', 'journal', 'chart'],
  );
  const today = h('section', { class: 'sp-today' });
  const howTo = dailyRoutine();
  const evidenceBody = h('div', { class: 'sp-evidence' });
  const evidence = h('details', { class: 'sp-fold' }, h('summary', {}, 'Strategy report card: how each strategy has done, and whether COT helps', infoTip('trades')), evidenceBody);
  const researchBody = h('div', {});
  const research = h('details', { class: 'sp-fold' }, h('summary', {}, 'Research: the strategy lab and the rule tests on your data', infoTip('rules')), researchBody);
  const filters = h('div', { class: 'sp-filters' });
  const list = h('div', { class: 'sp-list' });
  const detail = h('div', { class: 'sp-detail' }, h('p', { class: 'muted pad' }, 'Pick a setup from the list to see its live entry status, chart and step-by-step guide.'));
  // The detail's link chip: picking a setup tells its colour group; a linked symbol with a setup here selects it.
  const link = linkPanel({ id: 'setups', label: 'Setups detail', el: detail, accepts: isStockSymbol, apply: (s) => pickSymbol(s), active: () => !frame.el.hidden });
  function pickSymbol(symbol: string) {
    const match = horizon()?.setups.find((x) => x.symbol === symbol);
    if (!match || idOf(match) === selected || selected?.split(':')[2] === symbol) return;
    selected = idOf(match);
    render();
  }
  const alertLog = h('div', { class: 'sp-alerts' });
  /** The live scorecard and the account simulation (src/setups/scorecardView.ts). Both are rebuilt only when the time
   * frame, its strategies or the helper change; a new scan only re-reads the scorecard in place, so a simulation you ran
   * and an open Details fold stay put. */
  const proof = h('div', { class: 'sp-proof' });
  let proofFor = '';
  let scoreFor = '';
  let score: ReturnType<typeof scorecardPanel> | null = null;
  function renderProof(hr: HorizonResult | undefined) {
    const strategies = hr && !hr.error
      ? (Object.keys(hr.strategies) as StrategyKey[]).filter((k) => !hr.strategies[k].lab).map((k) => ({ key: k, name: hr.strategies[k].short ?? hr.strategies[k].name, sides: Object.keys(hr.strategies[k].sides ?? {}) as ('long' | 'short')[] }))
      : [];
    const key = `${prefs.horizon}|${helper.version ?? ''}|${strategies.map((s) => `${s.key}:${s.name}:${s.sides.join('/')}`).join(',')}`;
    const scan = String(hr?.updated ?? '');
    if (key !== proofFor) {
      proofFor = key;
      scoreFor = scan;
      score = scorecardPanel(prefs.horizon);
      proof.replaceChildren(score.el, accountSimPanel(prefs.horizon, strategies));
    } else if (scan !== scoreFor) {
      scoreFor = scan;
      score?.refresh();
    }
  }
  frame.body.replaceChildren(status, today, proof, filters, h('div', { class: 'sp-main' }, h('div', { class: 'sp-left' }, list, alertLog), detail), evidence, research, howTo);

  function setPref<K extends keyof typeof prefs>(k: K, v: (typeof prefs)[K]) {
    prefs[k] = v;
    save(PREFS_KEY, prefs);
    if (k === 'horizon') selected = null;
    render();
    syncWatches();
  }

  async function askNotify() {
    if (!('Notification' in window)) return toast('This browser has no desktop notifications; alerts will show on the page with a sound.');
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Alerts on: you\'ll get a notification when a watched setup is ready to enter.' : 'Notifications are blocked; alerts will still show here with a sound.');
    render();
  }

  function horizon(): HorizonResult | undefined {
    return data?.horizons?.[prefs.horizon];
  }

  async function refresh(force = false) {
    if (!helper.isConnected && !force) {
      status.textContent = 'Waiting for the helper…';
    }
    try {
      data = await engineRequest<Scan>('scanner.results', force ? { refresh: true } : {}, 30_000);
      render();
      syncWatches();
      syncHelperAlerts();
      // While a scan is running (or only a saved one is shown), check again soon: each time frame appears when done.
      // Only while the page is on screen: out of sight the 60 s timer is enough (start() checks again when it's opened).
      clearTimeout(soon);
      if (!frame.el.hidden && (data.scanning || (data.loading && !data.error))) soon = setTimeout(() => refresh(), 5_000);
    } catch (err) {
      status.replaceChildren(h('span', { class: 'down' }, (err as Error).message));
    }
  }

  // ----- Rendering -----

  function render() {
    horizonTabs.querySelectorAll<HTMLElement>('button').forEach((b) => b.classList.toggle('active', b.dataset.h === prefs.horizon));
    notifyBtn.textContent = 'Notification' in window && Notification.permission === 'granted' ? 'Alerts on' : 'Enable alerts';
    const info = HORIZONS.find((x) => x.key === prefs.horizon)!;
    const hr = horizon();
    if (!data) {
      status.textContent = 'Loading the latest scan…';
      return;
    }
    if (!data.horizons) {
      status.replaceChildren(h('b', {}, 'Update the helper to use the Setups page. '), 'Download the ZIP from GitHub again, replace your helper folder and restart it.');
      return;
    }
    const r = data.regime;
    status.replaceChildren(
      h('span', {}, `${info.label}: ${info.bars}, hold ${info.hold}.`),
      h('span', {}, 'Nasdaq-100 ', h('b', { class: r.qqqAbove200 === 1 ? 'up' : r.qqqAbove200 === -1 ? 'down' : '' }, r.qqqAbove200 === 1 ? 'above its 200-day average' : r.qqqAbove200 === -1 ? 'below its 200-day average' : 'trend unknown'), r.qqqWeek != null ? ` (week ${pct(r.qqqWeek)})` : ''),
      r.ndxCot != null ? h('span', { title: 'COT reading (3-year index): shown for context; it counts in grades only if the edge study passes' }, 'Futures commercials ', h('b', {}, `${r.ndxCot.toFixed(0)}/100`), ' ', h('a', { href: '#futures/cot', class: 'small' }, 'See all on Futures →')) : '',
      r.vix != null ? h('span', {}, `VIX ${r.vix.toFixed(1)}`) : '',
      h('span', { title: (data as { universe?: string }).universe ?? '' }, hr ? `${hr.scanned != null ? `${hr.scanned} stocks` : 'Scan'}${hr.updated ? ` · scanned ${timeAgo(hr.updated)}` : ''}` : 'this time frame is still loading…', data.stale ? h('b', { class: 'warn' }, ' · saved scan, refreshing…') : data.scanning ? ' · scanning now…' : data.nextScan ? ` · next scan in ${Math.max(1, Math.round((data.nextScan - Date.now() / 1000) / 60))} min` : '', data.error ? h('span', { class: 'down' }, ` · last scan failed: ${data.error}`) : ''),
    );
    renderToday(hr);
    renderProof(hr);
    renderEvidence(hr);
    researchBody.replaceChildren(...(hr && !hr.error ? [labPanel(hr), rulesPanel(hr)] : []));
    renderFilters();
    renderList(hr);
    renderDetail();
    renderAlerts();
  }

  /** "Your trades: 12 · +$340 · 58% won" from the journal, for trades filed under this strategy. */
  function ownLine(k: StrategyKey, short?: string) {
    const names = [STRATEGY_LABEL[k], short, k].filter(Boolean).map((x) => x!.toLowerCase());
    const row = [...(own?.values() ?? [])].find((r) => names.includes(r.key.toLowerCase()));
    if (!row) return '';
    const amount = `${row.net >= 0 ? '+' : '-'}$${Math.abs(row.net).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
    return h('p', { class: 'small sp-own', title: "Your own closed trades filed under this strategy in the Journal (real fills, after fees). The figures above are the scanner's paper record." },
      h('span', { class: 'muted' }, 'Your trades: '), `${row.n} · `, h('span', { class: row.net >= 0 ? 'up' : 'down' }, amount),
      row.winRate != null ? ` · ${Math.round(row.winRate * 100)}% won` : '', row.n < 30 ? h('span', { class: 'muted tiny' }, ' (too few to judge)') : '');
  }
  function loadOwn() {
    if (own || !journalReady()) return;
    own = new Map();
    engineRequest<{ trades: Trade[] }>('journal.list').then((d) => ((own = strategyRecord(d.trades)), render()), () => (own = null));
  }

  function renderEvidence(hr: HorizonResult | undefined) {
    if (!hr) return evidenceBody.replaceChildren(h('p', { class: 'empty-state' }, data?.loading ? 'The first scan is running: it downloads price history for every stock it scans (the most traded Nasdaq stocks: about 15 minutes the first time each day, then a few minutes). This page fills in by itself.' : 'This time frame is still being scanned; it appears here as soon as it is done.'));
    const cards = (Object.keys(hr.strategies) as StrategyKey[]).filter((k) => !hr.strategies[k].lab).map((k) => {
      const st = hr.strategies[k];
      if (!st) return '';
      const sideLine = (side: 'long' | 'short') => {
        const rec = st.sides?.[side];
        if (!rec) return '';
        const e = evidenceStrength(rec);
        return h('div', { class: 'sp-side-line small', title: e.plain }, h('span', { class: 'muted' }, side === 'long' ? 'Buys ' : 'Sells '), h('span', { class: `sp-verdict ${e.tone}` }, e.label), h('span', { class: 'muted tiny' }, ` ${rec.stats.trades} trades, ${pct(rec.stats.expectancy, 2)} each`));
      };
      const s = st.stats;
      const re = st.randomEntry;
      const mc = st.monteCarlo;
      // Headline: the stronger side (buys or sells), since setups are graded side by side.
      const sideRecs = st.sides ? [st.sides.long, st.sides.short].filter((x): x is SideRecord => !!x) : [];
      const best: SideRecord = sideRecs.sort((a, b) => (b.stats.expectancy ?? -1) - (a.stats.expectancy ?? -1))[0] ?? st;
      const ev = evidenceStrength(best);
      const verdict = st.sides ? `best: ${ev.label}` : ev.label;
      const tone = ev.tone;
      return h(
        'div',
        { class: `sp-card stat-card${prefs.strategy === k ? ' on' : ''}`, onclick: () => setPref('strategy', prefs.strategy === k ? 'all' : k), title: 'Show only this strategy' },
        h('div', { class: 'sp-card-head' }, h('b', {}, st.short || STRATEGY_LABEL[k]), st.sides ? '' : h('span', { class: `sp-verdict ${tone}` }, verdict)),
        st.sides ? h('div', {}, sideLine('long'), sideLine('short'), h('p', { class: 'muted tiny' }, termLabel('Why buys and sells are separate', 'sides'))) : h('p', { class: 'small' }, ev.plain),
        h('div', { class: 'sp-card-stats small' },
          h('span', {}, termLabel('Trades', 'trades'), ` ${s.trades}`),
          h('span', {}, termLabel('Win', 'winrate'), ` ${s.winRate != null ? `${Math.round(s.winRate * 100)}%` : '—'}`),
          h('span', {}, termLabel('Avg', 'avg'), ` ${pct(s.expectancy, 2)}`),
          h('span', {}, termLabel('PF', 'pf'), ` ${s.profitFactor != null ? String(s.profitFactor) : '—'}`),
        ),
        ownLine(k, st.short),
        h('details', { class: 'guide-more inline' }, h('summary', {}, 'Test details'),
          s.tStat != null ? h('p', { class: 'tiny' }, termLabel('t (same week = one bet)', 'tstat'), ` = ${s.tStat.toFixed(1)} over ${(s.effectiveTrades ?? s.trades).toLocaleString()} independent weeks`, s.tradesNeeded ? h('span', {}, ' · ', termLabel('weeks needed', 'needed'), ` ≈ ${s.tradesNeeded.toLocaleString()} (one-sided p 0.10, 80% power)`) : '') : '',
          re ? h('p', { class: 'tiny' }, termLabel('Random-entry test', 'randomentry'), ` (${(re.runs ?? 1000).toLocaleString()} runs): p = ${re.p.toFixed(3)}${re.pAdjusted != null ? `, ${re.pAdjusted.toFixed(3)} after correcting for ${re.family} tests` : ''}`, h('span', {}, ' ', infoTip('holm'))) : '',
          mc ? h('p', { class: 'tiny' }, termLabel('Monte Carlo', 'montecarlo'), `: next ${mc.horizon} trades end ahead in ${Math.round(mc.profitable * 100)}% of ${mc.runs.toLocaleString()} runs; typical ${pct(mc.median)}, bad case ${pct(mc.bad)}`) : '',
          ...(['long', 'short'] as const).map((side) => {
            const rb = st.sides?.[side]?.robust;
            return rb ? h('p', { class: `tiny ${rb.costs && rb.halves ? 'up' : 'down'}` }, termLabel(`${side === 'long' ? 'Buys' : 'Sells'}: robust`, 'outofsample'), `: double costs ${rb.costs ? '✓' : '✗'} · both halves ${rb.halves ? '✓' : '✗'}`) : '';
          }),
          st.forward ? h('p', { class: 'tiny' }, termLabel('Forward record', 'forward'), ` since ${st.forward.since ?? 'first shown'}: ${s.trades} of ${st.forward.needed} trades needed before it can be graded A`) : '',
        ),
      );
    });
    const e = hr.edge;
    const edge = h(
      'div',
      { class: 'sp-edge stat-card' },
      h('div', { class: 'sp-card-head' }, h('b', {}, termLabel('COT edge study', 'edge')), e?.variants ? h('span', { class: `sp-verdict ${e.passed ? 'up' : ''}` }, e.passed && e.chosen ? `counts in the grade${e.chosen.sign < 0 ? ' (works in reverse)' : ''}` : 'reading only') : h('span', { class: 'muted tiny' }, 'no COT data yet')),
      h('p', { class: 'small' }, e?.passed && e.chosen ? `COT counts in the grade: on your data the ${e.chosen.weeks}-week index at ${e.chosen.hi}/${e.chosen.lo} showed an edge${e.chosen.sign < 0 ? ', but in REVERSE (setups do better when commercials lean the other way)' : ''}.` : 'COT: reading only until it shows an edge on your data.'),
      h('p', { class: 'muted tiny' }, 'Every past stretch-and-turn, split by what commercial hedgers were doing, for a 26-week and a 3-year COT index at three thresholds. Whole weeks are shuffled (one COT reading per week) and the 6 versions are corrected for being tried together. COT counts in grades only if one passes; a missing reading then never counts as a pass.'),
      e?.variants?.length
        ? h('table', { class: 'data-table sp-edge-table small' }, h('thead', {}, h('tr', {}, h('th', {}, 'Index'), h('th', {}, 'Agree / against'), h('th', {}, 'Gap'), h('th', {}, 'p'), h('th', {}, termLabel('p corrected', 'holm')))),
            h('tbody', {}, ...e.variants.map((v) => h('tr', {}, h('td', {}, `${v.weeks} weeks, ${v.hi}/${v.lo}`), h('td', {}, `${v.groups.agree?.n ?? 0} / ${v.groups.against?.n ?? 0}`),
              h('td', { class: (v.test?.gap ?? 0) >= 0 ? 'up' : 'down' }, v.test ? pct(v.test.gap, 2) : '—'), h('td', {}, v.test ? v.test.p.toFixed(3) : '—'), h('td', {}, v.pAdjusted.toFixed(3))))))
        : '',
    );
    evidenceBody.replaceChildren(
      h('p', { class: 'muted small' }, 'How each strategy\'s rules would have done on every scanned stock in this time frame\'s history. "Trades" are real past signals; each result is then tested with 1,000 random simulations. Click a card to show only that strategy\'s setups.'),
      h('div', { class: 'sp-cards' }, ...cards, edge),
    );
  }

  /** The plain answer first: what's worth a look on this time frame today, and how the market leans. */
  // Today follows live prices too (a stop hit drops a setup out of the count), redrawn only when what it lists changes.
  let todayKey = '';
  function renderToday(hr: HorizonResult | undefined, onlyIfChanged = false) {
    if (!hr || hr.error) return ((todayKey = ''), today.replaceChildren());
    const r = data!.regime;
    const good = visibleAll(hr).filter((s) => (s.tier === 'A' || s.tier === 'B') && s.status !== 'forming');
    const live = good.map((s) => ({ s, z: entryZone(s, prices.get(s.symbol) ?? s.price) })).filter((x) => isLive(x.z.zone)); // stop hit, at target, window closed: over, not counted
    const key = `${prefs.horizon}|${live.map((x) => `${idOf(x.s)}:${x.z.label}`).join(',')}`;
    if (onlyIfChanged && key === todayKey) return;
    todayKey = key;
    const lean = r.qqqAbove200 === 1 ? 'The Nasdaq-100 is above its 200-day average: buys go with the long-term trend.' : r.qqqAbove200 === -1 ? 'The Nasdaq-100 is below its 200-day average: sells go with the long-term trend; use smaller size on buys.' : r.qqqWeekly === 1 ? 'The Nasdaq-100 is in a weekly uptrend.' : r.qqqWeekly === -1 ? 'The Nasdaq-100 is in a weekly downtrend.' : 'The Nasdaq-100 has no clear trend: be pickier and use smaller size.';
    const info = HORIZONS.find((x) => x.key === prefs.horizon)!;
    today.replaceChildren(
      h('div', { class: 'sp-today-head' }, h('b', {}, live.length ? `${live.length} trade${live.length === 1 ? '' : 's'} worth a look on the ${info.label.toLowerCase()} time frame` : `Nothing to act on in ${info.label.toLowerCase()} right now`)),
      live.length
        ? h('ul', { class: 'sp-today-list small' }, ...live.slice(0, 5).map(({ s, z }) => h('li', {}, h('a', { href: '#setups', onclick: (e: Event) => (e.preventDefault(), (selected = idOf(s)), render()) },
            h('b', tickerAttr(s.symbol), s.symbol), ' ', h('span', { class: s.direction > 0 ? 'up' : 'down' }, s.direction > 0 ? 'BUY' : 'SELL'), ' ', h('i', { class: `tier tier-${s.tier}` }, s.tier!), h('span', { class: z.tone }, ` ${z.label}`),
            h('span', { class: 'muted' }, s.trade ? ` · triggered ${s.trade.filled}` : ` · ${s.direction > 0 ? 'above' : 'below'} ${usd(s.plan.trigger)}, stop ${usd(s.plan.stop)}`)))))
        : h('p', { class: 'small muted' }, hr.setups.length ? 'No A or B setup is waiting for an entry. That\'s normal: good setups don\'t appear every day. Check the other time frames, or come back after the next close.' : 'No stock has every condition lined up. Sitting out is a position.'),
      h('p', { class: 'small' }, lean),
      sectorRisk(live.map((x) => x.s)),
      hr.fullHistoryDays && (hr.historyDays ?? 0) < hr.fullHistoryDays
        ? h('p', { class: 'small warn' }, `Hourly grades are capped at B: only ${Math.round(hr.historyDays ?? 0)} days of hourly history so far (2 years needed, unless the same strategy also passes on daily bars). The helper keeps every 30-minute bar from now on${data?.alpaca ? ' and has added older bars from Alpaca' : '; add free Alpaca keys in Settings to load about 3 years at once'}.`)
        : '',
    );
  }

  /** Total open risk per sector if every listed A/B trade is on at the guide's risk per trade (display only). */
  function sectorRisk(list: Setup[]) {
    if (!list.length) return '';
    let risk = 0.5;
    try {
      risk = JSON.parse(localStorage.getItem('tp-guide-size') || '{}').risk || 0.5;
    } catch {
      /* default */
    }
    const by = new Map<string, number>();
    for (const s of list) by.set(s.sector ?? 'Other', (by.get(s.sector ?? 'Other') ?? 0) + 1);
    const parts = [...by].sort((a, b) => b[1] - a[1]).map(([sec, n]) => `${sec}: ${n} trade${n === 1 ? '' : 's'}, ${(n * risk).toFixed(1)}% at risk`);
    return h('p', { class: 'small' }, termLabel('Open risk per sector', 'sector'), ` (at ${risk}% a trade): ${parts.join('; ')}; whole book ${(list.length * risk).toFixed(1)}%.`);
  }

  /** What the strategy lab tried today, what went forward and what survived the unseen-data test. */
  /** The weekly rule tests on the owner's own data: which version of each rule wins, and does it match the rules in use? */
  function rulesPanel(hr: HorizonResult) {
    const R = hr.ruleTests;
    if (!R) return h('div', { class: 'sp-lab muted small' }, termLabel('Rule tests on your real data', 'rules'), hr.rulesRunning ? ': running in the background (a few minutes)…' : ': run once a week per time frame in the background; results appear here.');
    const qs = Object.values(R.questions);
    return h('details', { class: 'sp-lab' },
      h('summary', {}, termLabel(`Rule tests on your real data (${R.stocks} stocks, ${R.bars.toLocaleString()} bars)`, 'rules'), ' ',
        h('span', { class: `sp-verdict ${R.agrees ? 'up' : 'warn'}` }, R.agrees ? 'agrees with the rules in use' : 'differs from the rules in use: see below'), R.ran ? h('span', { class: 'muted tiny' }, ` · ran ${timeAgo(R.ran)}`) : ''),
      h('p', { class: 'muted tiny' }, 'Each question tries its versions simplest first. A version survives if it makes money after costs and beats random entries (p ≤ 0.10). The simplest survivor wins; if none survives, the simplest one that is as good. The rules in use never switch by themselves.'),
      h('table', { class: 'data-table small' }, h('thead', {}, h('tr', {}, h('th', {}, 'Question'), h('th', {}, 'Side'), h('th', {}, 'Winner'), h('th', {}, 'Versions: avg after costs · p'))),
        h('tbody', {}, ...qs.flatMap((q) => Object.entries(q.sides).map(([side, x]) => h('tr', {}, h('td', {}, q.title), h('td', {}, side === 'long' ? 'buys' : 'sells'), h('td', { class: x.anySurvives ? 'up' : 'muted' }, x.winner),
          h('td', { class: 'tiny' }, x.rows.map((r) => `${r.id}: ${pct(r.expectancy, 2)} · ${r.p != null ? r.p.toFixed(2) : '—'}${r.survives ? ' ✓' : ''}`).join('  |  '))))))),
    );
  }

  /** What the strategy lab tried, and its saved survivors with their forward records. */
  function labPanel(hr: HorizonResult) {
    const L = hr.lab;
    if (!L) return h('div', { class: 'sp-lab muted small' }, termLabel('Strategy lab', 'lab'), hr.labRunning ? ': testing rule combinations in the background (a few minutes)…' : ': runs once a week per time frame.');
    const unseen = `${Math.round((1 - L.trainShare) * 100)}%`;
    return h(
      'div',
      { class: 'sp-lab' },
      h('div', { class: 'sp-card-head' }, h('b', {}, termLabel('Strategy lab', 'lab')), h('span', { class: `sp-verdict ${L.validated ? 'up' : ''}` }, L.validated ? `${L.validated} passed` : 'nothing passed')),
      h('p', { class: 'small' },
        `Tried ${(L.tried ?? 0).toLocaleString()} rule combinations from 11 trading theories (re-run weekly). ${L.folds ? `Walk-forward: each combination was picked on older data and judged on ${L.folds} later windows it had never seen (the newest ${unseen} of history), with a ${L.embargo}-bar gap so no trade crosses the line.` : ''} `,
        L.validated ? 'Passing ones are saved and appear as "Lab: …" setups, judged only on trades after the day they were first shown (B at most until 30 such trades).' : 'None held up on unseen data, so nothing new was added: that is the lab protecting you from luck.'),
      L.survivors?.length ? h('ul', { class: 'small' }, ...L.survivors.map((x) => h('li', {}, h('b', {}, x.name.replace('Lab: ', '')), h('span', { class: 'muted' }, ` · first shown ${x.firstShownDate}; graded on trades since then only`)))) : '',
      h('div', { class: 'sp-lab-stats small' },
        L.pbo != null ? h('span', {}, termLabel('Overfitting risk (PBO)', 'pbo'), ` ${Math.round(L.pbo * 100)}%`) : '',
        L.effectiveTrials ? h('span', {}, termLabel('Independent ideas tried', 'efftrials'), ` ${L.effectiveTrials}`) : '',
        L.graveyard != null ? h('span', {}, termLabel('Graveyard', 'graveyard'), ` ${L.graveyard} rejected so far`) : '',
        L.ran ? h('span', { class: 'muted' }, `ran ${timeAgo(L.ran)}`) : ''),
      L.results?.length // a lab saved while it was running carries only its survivors
        ? h('table', { class: 'sp-edge-table small' },
            h('thead', {}, h('tr', {}, h('th', {}, 'Rule combination'), h('th', {}, 'Older data'), h('th', {}, 'Unseen data'), h('th', {}, termLabel('p', 'qvalue')), h('th', {}, termLabel('DSR', 'dsr')), h('th', {}, ''))),
            h('tbody', {}, ...L.results.map((r) => h('tr', { title: `${r.description}${r.theory ? `\nTheory: ${r.theory}` : ''}${r.rejected?.length ? `\nRejected: ${r.rejected.join('; ')}` : ''}` },
              h('td', {}, r.name.replace('Lab: ', ''), r.folds != null ? h('span', { class: 'muted tiny' }, ` · ${r.folds}/${L.folds ?? 1} windows`) : ''),
              h('td', {}, `${pct(r.train.expectancy, 2)} · ${r.train.trades}`),
              h('td', { class: (r.test.expectancy ?? 0) > 0 ? 'up' : 'down' }, `${pct(r.test.expectancy, 2)} · ${r.test.trades}`),
              h('td', {}, r.pAdjusted.toFixed(3)),
              h('td', {}, r.dsr != null ? r.dsr.toFixed(2) : '—'),
              h('td', { class: r.validated ? 'up' : 'muted' }, r.validated ? '✓ passed' : h('span', { title: r.rejected?.join('; ') }, `✗ ${r.rejected?.[0] ?? ''}`))))))
        : h('p', { class: 'muted tiny' }, 'No combination had enough profitable trades on the older data to go forward.'),
      h('p', { class: 'muted tiny' }, 'Each cell: average per trade after costs · number of trades. Hover a row for the rule, its theory and why it was rejected.'),
    );
  }

  function renderFilters() {
    const seg = <T extends string>(key: 'grade' | 'side' | 'sort', options: [T, string][]) =>
      h('div', { class: 'segmented small' }, ...options.map(([v, label]) => h('button', { class: prefs[key] === v ? 'active' : '', onclick: () => setPref(key, v as never) }, label)));
    filters.replaceChildren(
      h('span', { class: 'sp-legend small' }, termLabel('Grades', 'grade'), ' ', h('i', { class: 'tier tier-A' }, 'A'), ' take it ', h('i', { class: 'tier tier-B' }, 'B'), ' half size ', h('i', { class: 'tier tier-C' }, 'C'), ' watch only'),
      seg('grade', [['ab', 'A & B only'], ['all', 'All grades']]),
      seg('side', [['all', 'Buys & sells'], ['buy', 'Buys'], ['sell', 'Sells']]),
      h('label', { class: 'small muted' }, 'Sort ', h('select', { class: 'input small-select', onchange: (e: Event) => setPref('sort', (e.target as HTMLSelectElement).value as never) }, ...([['grade', 'Best grade'], ['rr', 'Reward:risk'], ['mc', 'Monte Carlo % ahead'], ['new', 'Newest']] as const).map(([v, l]) => h('option', { value: v, selected: prefs.sort === v }, l)))),
      h('label', { class: 'small sp-auto', title: 'Watch every A and B setup automatically and alert when one reaches its entry' }, h('input', { type: 'checkbox', checked: prefs.autoAlert, onchange: (e: Event) => (setPref('autoAlert', (e.target as HTMLInputElement).checked), syncWatches(), syncHelperAlerts()) }), ' Alert me on A & B entries'),
      prefs.strategy !== 'all' ? h('button', { class: 'btn small', onclick: () => setPref('strategy', 'all') }, `${horizon()?.strategies[prefs.strategy]?.short ?? STRATEGY_LABEL[prefs.strategy]} only ✕`) : '',
    );
  }

  /** Every setup of this time frame for the chosen strategy (ignoring the grade and side filters). */
  function visibleAll(hr: HorizonResult): Setup[] {
    return hr.setups.filter((s) => prefs.strategy === 'all' || s.strategy === prefs.strategy);
  }

  function visible(hr: HorizonResult): Setup[] {
    const rank = { A: 0, B: 1, C: 2 } as const;
    const out = hr.setups.filter(
      (s) =>
        (prefs.strategy === 'all' || s.strategy === prefs.strategy) &&
        (prefs.grade === 'all' || s.tier === 'A' || s.tier === 'B') &&
        (prefs.side === 'all' || (prefs.side === 'buy') === s.direction > 0),
    );
    const mc = (s: Setup) => s.monteCarlo?.profitable ?? -1;
    // Setups that are over (stop hit, target reached, entry window closed) go to the bottom whatever the sort.
    const over = new Map(out.map((s) => [s, isOver(entryZone(s, prices.get(s.symbol) ?? s.price).zone)]));
    return out.sort((a, b) =>
      Number(over.get(a)) - Number(over.get(b)) ||
      (prefs.sort === 'rr' ? (b.plan.riskReward ?? 0) - (a.plan.riskReward ?? 0)
        : prefs.sort === 'mc' ? mc(b) - mc(a)
          : prefs.sort === 'new' ? Number(!!b.new) - Number(!!a.new) || b.signalDate.localeCompare(a.signalDate)
            : rank[a.tier ?? 'C'] - rank[b.tier ?? 'C'] || Number(a.status === 'forming') - Number(b.status === 'forming') || b.score - a.score),
    );
  }

  function renderList(hr: HorizonResult | undefined) {
    if (!hr) return list.replaceChildren(h('p', { class: 'empty-state' }, data?.loading ? 'The first scan is running: it downloads price history for every stock it scans (the most traded Nasdaq stocks: about 15 minutes the first time each day, then a few minutes). This page fills in by itself.' : 'This time frame is still being scanned; it appears here as soon as it is done.'));
    if (hr.error) return list.replaceChildren(h('p', { class: 'muted pad' }, hr.error));
    const rows = visible(hr);
    if (!rows.length) {
      const all = hr.setups.length;
      return list.replaceChildren(
        h('div', { class: 'empty-state setups-empty' }, h('b', {}, all ? 'No A or B setups on this time frame right now.' : 'No setups on this time frame right now.'),
          h('span', { class: 'muted small' }, all ? ` ${all} lower-grade idea${all === 1 ? '' : 's'} under "All grades". ` : ' Nothing has every condition lined up. Sitting out is a position. '),
          all ? h('button', { class: 'btn small', onclick: () => setPref('grade', 'all') }, 'Show all grades') : ''),
      );
    }
    if (!selected || !rows.some((s) => idOf(s) === selected)) selected = idOf(rows.find((s) => s.symbol === links.symbolFor('setups')) ?? rows[0]);
    // The list is rebuilt on every pick and price update: keep keyboard focus on the same setup's row.
    const over = rows.filter((x) => isOver(entryZone(x, prices.get(x.symbol) ?? x.price).zone)).length;
    const focusedId = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).closest<HTMLElement>('tr[data-id]')?.dataset.id : undefined;
    list.replaceChildren(
      withTableTools(h('table', { class: 'data-table sp-table' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Stock'), h('th', {}, termLabel('Grade', 'grade')), h('th', {}, termLabel('Right now', 'entryzone')), h('th', { class: 'num' }, 'Entry'), h('th', { class: 'num' }, termLabel('Stop', 'stop')), h('th', { class: 'num' }, 'Target'), h('th', { class: 'num' }, 'Hold'))),
        h('tbody', {}, ...rows.map(row)),
      ) as HTMLTableElement, { id: `setups:${prefs.horizon}`, columns: { '': 'none' } }),
      h('p', { class: 'muted tiny' }, `${rows.length} shown of ${hr.setups.length}${over ? ` (${over} over: stop hit, at target or entry window closed; listed last and left out of Today)` : ''}. Signals come from finished ${HORIZONS.find((x) => x.key === prefs.horizon)!.bars.split(',')[0]}; the 5-minute scans update prices, triggers and grades.`),
    );
    if (focusedId) list.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(focusedId)}"]`)?.focus({ preventScroll: true });
  }

  function row(s: Setup) {
    const id = idOf(s);
    const z = entryZone(s, prices.get(s.symbol) ?? s.price);
    const long = s.direction > 0;
    const label = watched.has(id) ? `Stop watching ${s.symbol}` : `Watch ${s.symbol}: alert me when it's time to enter`;
    return activatable(h(
      'tr',
      { class: `${id === selected ? 'sel' : ''}`, 'data-id': id, 'aria-current': id === selected ? 'true' : undefined, onclick: () => ((selected = id), render(), link.publish(s.symbol)) },
      h('td', {}, h('button', { class: `sp-star${watched.has(id) ? ' on' : ''}`, title: label, 'aria-label': label, 'aria-pressed': String(watched.has(id)), onclick: (e: Event) => (e.stopPropagation(), toggleWatch(s)) }, watched.has(id) ? '★' : '☆')),
      h('td', {}, h('b', tickerAttr(s.symbol), s.symbol), ' ', h('span', { class: `sp-side ${long ? 'up' : 'down'}` }, long ? 'BUY' : 'SELL'), s.new ? h('span', { class: 'new-chip' }, 'New') : '', s.conflict ? h('span', { class: 'sp-warn', title: `${s.conflict.strategy} says the opposite` }, ' ⚠') : '', h('div', { class: 'muted tiny' }, s.strategyName.split(' (')[0])),
      h('td', {}, s.tier ? h('i', { class: `tier tier-${s.tier}` }, s.tier) : ''),
      h('td', { class: z.tone }, z.label),
      h('td', { class: 'num' }, usd(s.trade?.entry ?? s.plan.trigger)),
      h('td', { class: 'num down' }, usd(s.plan.stop)),
      ((tp) => h('td', { class: 'num up', title: tp.note }, usd(tp.price), tp.tested ? '' : h('span', { class: 'muted tiny' }, ' 2R')))(takeProfit(s)),
      h('td', { class: 'num muted' }, holdShort(s)),
    ));
  }

  // ----- Detail: live status, chart, guide -----

  let chart: IChartApi | null = null;
  let detailId: string | null = null;

  function renderDetail() {
    const hr = horizon();
    const s = hr?.setups.find((x) => idOf(x) === selected);
    detail.hidden = !s; // nothing to show until there is a list to pick from
    if (!s) {
      detailId = null;
      return;
    }
    const id = idOf(s);
    if (id === detailId) return updateLive(s); // keep the chart and the size calculator as they are
    detailId = id;
    chart?.remove();
    chart = null;
    const chartBox = h('div', { class: 'sp-chart' });
    const live = h('div', { class: 'sp-live' });
    const watchBtn = h('button', { class: 'btn small', onclick: () => (toggleWatch(s), render()) });
    const strat = hr!.strategies[s.strategy as StrategyKey];
    detail.replaceChildren(
      h('div', { class: 'sp-detail-head' }, link.chip, h('h2', tickerAttr(s.symbol), s.symbol), h('span', { class: 'muted' }, `${s.strategyName} · ${HORIZONS.find((x) => x.key === prefs.horizon)!.label} · ${s.plan.holdText ?? s.plan.horizon}`), h('span', { class: 'spacer' }), watchBtn, h('button', { class: 'btn small', onclick: () => onOpenChart({ provider: 'schwab', symbol: s.symbol }) }, 'Open chart'),
        s.direction > 0 ? h('button', { class: 'btn small primary sp-trade', disabled: !canTrade(s), title: tradeBlock(s) ?? 'Open the order ticket filled from this plan and sized by your risk % (key t). You still preview and confirm.', 'aria-keyshortcuts': 't', onclick: () => tradeSelected() }, 'Trade this ▸') : ''),
      !canTrade(s) && s.direction > 0 ? h('p', { class: 'muted small sp-trade-why' }, `Trade this is off: ${tradeBlock(s)}`) : '',
      live,
      chartBox,
      tradeGuideBody(s, strat, onOpenChart, data?.regime.qqqAbove200 ?? null),
    );
    updateLive(s);
    drawChart(chartBox, s);
    if (!quoteStops.has(s.symbol)) watchQuote(s.symbol);
  }

  /** The selected setup and its strategy (the detail shows it). */
  function current(): { s: Setup; strat: StrategyInfo | undefined } | null {
    const hr = horizon();
    const s = hr?.setups.find((x) => idOf(x) === selected);
    return s ? { s, strat: hr!.strategies[s.strategy as StrategyKey] } : null;
  }

  /** Trade this: the linked panels follow the symbol and the Trade page's ticket is filled from the plan. */
  function tradeSelected() {
    const cur = current();
    if (!cur) return;
    const blocked = tradeBlock(cur.s);
    if (blocked) return toast(blocked);
    link.publish(cur.s.symbol);
    void tradeSetup(cur.s, cur.strat, data?.regime.qqqAbove200 ?? null, prices.get(cur.s.symbol) ?? cur.s.price);
  }

  /** Keys on this page: ↑/↓ (or j/k) move through the list, t opens the ticket for the selected setup. */
  function onKey(e: KeyboardEvent) {
    if (frame.el.hidden || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal-backdrop, .cmd-palette')) return;
    const t = e.target instanceof HTMLElement ? e.target : document.body;
    if (t.closest('input, select, textarea, [contenteditable="true"]')) return;
    const key = e.key;
    if (key === 't') {
      e.preventDefault();
      tradeSelected();
      return;
    }
    const step = key === 'ArrowDown' || key === 'j' ? 1 : key === 'ArrowUp' || key === 'k' ? -1 : 0;
    if (!step || (!list.contains(t) && t !== document.body && !frame.el.contains(t))) return;
    const hr = horizon();
    if (!hr) return;
    const rows = visible(hr);
    const i = rows.findIndex((x) => idOf(x) === selected);
    const next = rows[Math.min(rows.length - 1, Math.max(0, i + step))];
    if (!next) return;
    e.preventDefault();
    selected = idOf(next);
    render();
    link.publish(next.symbol);
    list.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(selected)}"]`)?.focus();
  }
  document.addEventListener('keydown', onKey);

  function updateLive(s: Setup) {
    const live = detail.querySelector('.sp-live');
    const watchBtn = detail.querySelector<HTMLButtonElement>('.sp-detail-head .btn');
    if (watchBtn) watchBtn.textContent = watched.has(idOf(s)) ? '★ Watching' : '☆ Watch & alert';
    if (!live) return;
    const price = prices.get(s.symbol) ?? s.price;
    const z = entryZone(s, price);
    live.className = `sp-live zone-${z.zone}`;
    live.replaceChildren(h('div', {}, h('b', {}, z.label), h('span', { class: 'muted small' }, ` · ${usd(price)}${prices.has(s.symbol) ? ' live' : ' at the last scan'}`)), h('p', { class: 'small' }, z.detail));
  }

  async function drawChart(box: HTMLElement, s: Setup) {
    const tf = HORIZONS.find((x) => x.key === (s.horizon ?? prefs.horizon))!.tf;
    try {
      const bars = (await schwab.loadHistory(s.symbol, tf, new AbortController().signal)).slice(-150);
      if (!box.isConnected) return;
      chart = createChart(box, {
        ...chartThemeOptions(true), // our square dotted grid (src/chart/grid.ts) and theme colours from creation
        autoSize: true,
        layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: THEME.text },
        rightPriceScale: { borderColor: THEME.border },
        timeScale: { borderColor: THEME.border, timeVisible: tf === '1h' },
      });
      followTheme(chart, { transparent: true, hideVertGrid: true });
      const series: ISeriesApi<'Candlestick'> = chart.addSeries(CandlestickSeries, { upColor: THEME.up, downColor: THEME.down, wickUpColor: THEME.up, wickDownColor: THEME.down, borderVisible: false });
      series.setData(bars.map((b) => ({ time: b.time as never, open: b.open, high: b.high, low: b.low, close: b.close })));
      const line = (price: number, color: string, title: string) => series.createPriceLine({ price, color, lineWidth: 2, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title });
      line(s.trade?.entry ?? s.plan.trigger, '#2962ff', s.trade ? 'Entered' : 'Entry');
      line(s.plan.stop, THEME.down, 'Stop');
      const tp = takeProfit(s);
      line(tp.price, THEME.up, tp.tested ? 'Target' : '2R guide');
      chart.timeScale().fitContent();
    } catch (err) {
      box.replaceChildren(h('p', { class: 'muted small pad' }, `Chart unavailable: ${(err as Error).message}`));
    }
  }

  // ----- Watching and alerts -----

  function toggleWatch(s: Setup) {
    const id = idOf(s);
    if (watched.has(id)) {
      watched.delete(id);
      if (helperOn) deleteHelperAlert({ setupId: id }).catch(() => {});
    } else {
      watched.add(id);
      toast(`Watching ${s.symbol}: you'll get an alert when it's time to enter${helperOn ? ', even with the platform closed' : ''}.`);
    }
    save(WATCH_KEY, [...watched]);
    syncWatches();
    syncHelperAlerts();
    render();
  }

  /** Mirrors the stars and "Alert me on A & B entries" into helper alerts, so they fire with this tab closed. */
  let syncing = false;
  async function syncHelperAlerts() {
    if (syncing) return;
    syncing = true;
    try {
      helperOn = await helperAlertsAvailable();
      if (!helperOn) return;
      const list = (await listHelperAlerts()).alerts;
      const hasAll = list.some((a) => a.kind === 'setups_ab');
      if (prefs.autoAlert && !hasAll) await saveHelperAlert({ kind: 'setups_ab', note: 'From the Setups page' });
      if (!prefs.autoAlert && hasAll) await deleteHelperAlert({ kind: 'setups_ab' });
      const have = new Set(list.filter((a) => a.kind === 'setup').map((a) => a.setupId));
      const all = Object.values(data?.horizons ?? {}).flatMap((x) => x?.setups ?? []);
      for (const s of all) if (watched.has(idOf(s)) && !have.has(idOf(s))) await saveHelperAlert({ kind: 'setup', setup: s, note: 'Watched on the Setups page' });
      renderAlerts();
    } catch {
      /* the page's own alerts keep working */
    } finally {
      syncing = false;
    }
  }

  /** Setups followed live: the starred ones, plus every A and B setup when auto-alerts are on. */
  function followed(): Setup[] {
    const all = Object.values(data?.horizons ?? {}).flatMap((x) => x?.setups ?? []);
    return all.filter((s) => watched.has(idOf(s)) || (prefs.autoAlert && (s.tier === 'A' || s.tier === 'B') && s.status !== 'forming'));
  }

  function syncWatches() {
    const wanted = new Set(followed().map((s) => s.symbol));
    const hr = horizon();
    for (const s of hr ? visible(hr) : []) wanted.add(s.symbol); // so every row's status uses the live price
    for (const [sym, stop] of quoteStops) if (!wanted.has(sym)) (stop(), quoteStops.delete(sym));
    for (const sym of wanted) if (!quoteStops.has(sym)) watchQuote(sym);
    for (const s of followed()) checkZone(s, prices.get(s.symbol) ?? s.price, true);
  }

  function watchQuote(symbol: string) {
    quoteStops.set(symbol, subscribeQuote({ provider: 'schwab', symbol }, (q) => {
      if (!q.last) return;
      prices.set(symbol, q.last);
      for (const s of followed()) if (s.symbol === symbol) checkZone(s, q.last, false);
      const cur = horizon()?.setups.find((x) => idOf(x) === selected);
      if (cur?.symbol === symbol) updateLive(cur);
      relist();
    }));
  }

  // Redraw the list (its Status column follows live prices) at most once per animation frame.
  let relistQueued = false;
  function relist() {
    if (relistQueued) return;
    relistQueued = true;
    requestAnimationFrame(() => ((relistQueued = false), renderList(horizon()), renderToday(horizon(), true)));
  }

  /** Alerts when a followed setup moves into "getting close" or "entry zone now" (once per change). */
  function checkZone(s: Setup, price: number, quiet: boolean) {
    const id = idOf(s);
    const z = entryZone(s, price);
    const before = zones.get(id);
    zones.set(id, z.zone);
    if (quiet || before === z.zone || !(z.zone === 'entry' || z.zone === 'approaching')) return;
    const text = `${s.symbol} ${s.direction > 0 ? 'BUY' : 'SELL'} (${s.tier}-grade, ${HORIZONS.find((x) => x.key === (s.horizon ?? 'swing'))!.label}): ${z.label}. ${z.detail}`;
    alerts.unshift({ at: Date.now(), text, tone: z.tone });
    alerts.splice(20);
    renderAlerts();
    if (helperOn && z.zone === 'entry') return; // the helper sends this one (to open tabs and the phone)
    beep();
    toast(`${s.symbol}: ${z.label}`);
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(`${s.symbol}: ${z.label}`, { body: z.detail, tag: id });
      } catch {
        /* some browsers only allow notifications from a service worker */
      }
    }
  }

  function renderAlerts() {
    alertLog.replaceChildren(
      h('h3', {}, 'Entry alerts'),
      alerts.length
        ? h('ul', { class: 'sp-alert-list small' }, ...alerts.map((a) => h('li', { class: a.tone }, h('span', { class: 'muted tiny' }, new Date(a.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })), ' ', a.text)))
        : h('p', { class: 'muted tiny' }, `Following ${followed().length} setup${followed().length === 1 ? '' : 's'} with live prices. An alert appears here (with a sound${'Notification' in window && Notification.permission === 'granted' ? ' and a notification' : ''}) when one gets close to or reaches its entry. ${helperOn ? 'The helper also sends entry alerts with this tab closed (to your phone if set up in Settings).' : 'Keep this tab open.'}`),
    );
  }

  return {
    el: frame.el,
    /** Shows one setup (from Home's morning brief): `horizon:strategy:symbol:signalDate`. */
    open(id: string) {
      const h = id.split(':')[0] as Horizon;
      if (HORIZONS.some((x) => x.key === h) && prefs.horizon !== h) {
        prefs.horizon = h;
        save(PREFS_KEY, prefs);
      }
      selected = id;
      link.publish(id.split(':')[2] ?? ''); // so start() doesn't pick another symbol from the link group
      if (data) render();
      requestAnimationFrame(() => list.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: false }));
    },
    start() {
      const wanted = link.wanted();
      if (wanted) pickSymbol(wanted);
      refresh();
      loadOwn();
      timer ??= setInterval(() => refresh(), REFRESH_MS);
    },
    // Keep watching in the background so alerts still fire while you look at other pages.
  };
}
