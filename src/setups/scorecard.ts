/**
 * Words and numbers for the Setups page's live scorecard and account simulation (helper setups.scorecard /
 * setups.account; engine/scorecard.py, engine/accountsim.py). Pure; tested in scorecard.test.ts.
 */
export interface ScoreRow {
  shown: number;
  triggered: number;
  missed: number;
  open: number;
  waiting: number;
  closed: number;
  winRate: number | null;
  avgR: number | null;
  totalR: number;
  expectedR: number | null;
  enough: boolean;
}
export interface ScoreRecord {
  key: string;
  shownAt: number;
  horizon: string;
  symbol: string;
  strategy: string;
  strategyName: string;
  direction: number;
  tier: 'A' | 'B' | 'C';
  signalDate?: string;
  late: boolean;
  outcome: { state: 'waiting' | 'missed' | 'open' | 'closed' | 'unknown'; r?: number | null; reason?: string; why?: string };
}
export interface ScorecardReply {
  summary: { since: number | null; all: ScoreRow; tiers: Record<'A' | 'B' | 'C', ScoreRow>; strategies: (ScoreRow & { horizon: string; strategy: string; name: string; direction: number })[]; late: number; minJudge: number };
  recent: ScoreRecord[];
}
export interface SimResult {
  start: number;
  end: number;
  total: number;
  yearly: number | null;
  maxDrawdown: number;
  taken: number;
  skipped: { full: number; cash: number };
  worstStreak: number;
  winRate: number | null;
  exposure: number | null;
  from: number | null;
  to: number | null;
  curve: [number, number][];
}
export interface SimReply {
  name: string;
  side: 'long' | 'short';
  trades: number;
  account: number;
  riskPct: number;
  maxOpen: number;
  result: SimResult;
  stress: { runs: number; totalLow: number; totalMid: number; totalHigh: number; worstFall: number; typicalFall: number; lossChance: number } | null;
  qqq: { end: number; total: number; yearly: number | null; maxDrawdown: number; curve: [number, number][] } | null;
  asOf: number;
}

const r1 = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}R`;
const pct = (v: number, d = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(d)}%`;
const usd = (v: number) => '$' + Math.round(v).toLocaleString('en-US');
const day = (t: number) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export const fmtR = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : r1(v));
export const fmtWin = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 100)}%`);

/** The scorecard in one sentence (the plain layer). */
export function scorecardSentence(s: ScorecardReply['summary']): string {
  if (!s.since || !s.all.shown) return 'Recording starts with the next scan: every setup this page shows is written down the moment it is shown, then followed to its result.';
  const since = day(s.since);
  const a = s.tiers.A;
  const head = `Since ${since} the page has shown ${s.all.shown} setup${s.all.shown === 1 ? '' : 's'} before their trade began; ${s.all.closed} ${s.all.closed === 1 ? 'has' : 'have'} finished`;
  if (!s.all.closed) return `${head}. Results appear as trades finish.`;
  const best = a.closed ? a : s.all;
  const which = a.closed ? 'A setups' : 'they';
  const vs = best.expectedR != null ? ` (the backtest expected ${r1(best.expectedR)})` : '';
  const judge = best.enough ? '' : ` Too few to judge yet: ${s.minJudge} finished trades are needed.`;
  return `${head}. ${which[0].toUpperCase()}${which.slice(1)} averaged ${fmtR(best.avgR)} a trade, ${fmtWin(best.winRate)} won${vs}.${judge}`;
}

/** Plain words for one record's state. */
export function stateText(r: ScoreRecord): string {
  const o = r.outcome;
  if (o.state === 'closed') return `${fmtR(o.r)} · ${o.reason === 'target' ? 'hit target' : o.reason === 'stop' ? 'stopped out' : o.reason === 'break-even' ? 'out at break-even' : o.reason === 'trail' ? 'trailing stop' : o.reason === 'exit rule' ? 'exit rule' : 'time limit'}`;
  if (o.state === 'open') return `In trade · ${fmtR(o.r)} so far`;
  if (o.state === 'missed') return 'Never triggered';
  if (o.state === 'unknown') return o.why ?? 'Unknown';
  return 'Waiting for the trigger';
}

/** The account simulation in two sentences: what happened, and against holding QQQ. */
export function simSentence(x: SimReply): string {
  const r = x.result;
  const who = `${x.name} ${x.side === 'long' ? 'buys' : 'sells'}`;
  if (!r.taken) return `${who}: no trade fitted the account with these settings.`;
  const yr = r.yearly != null ? `, ${pct(r.yearly)} a year` : '';
  const head = `Starting with ${usd(x.account)} and risking ${x.riskPct}% a trade, ${who} would have ended at ${usd(r.end)} (${pct(r.total)}${yr}) from ${r.from ? day(r.from) : '—'} to ${r.to ? day(r.to) : '—'}.`;
  const q = x.qqq ? ` Holding QQQ over the same dates: ${usd(x.qqq.end)} (${pct(x.qqq.total)}), largest fall ${pct(x.qqq.maxDrawdown)}.` : '';
  return `${head} Largest fall ${pct(r.maxDrawdown)}; worst run of losses ${r.worstStreak} in a row.${q}`;
}

/** The stress test in one sentence. */
export function stressSentence(x: SimReply): string {
  const s = x.stress;
  if (!s) return 'Too few months of trades to reshuffle.';
  return `In ${s.runs} reshuffled histories the middle result was ${pct(s.totalMid)} (9 in 10 between ${pct(s.totalLow)} and ${pct(s.totalHigh)}); 1 in 20 had a fall worse than ${pct(s.worstFall)}, and ${Math.round(s.lossChance * 100)}% lost money.`;
}

/** What the account skipped, in words (empty when nothing was). */
export function skippedText(x: SimReply): string {
  const { full, cash } = x.result.skipped;
  const parts = [full ? `${full} because ${x.maxOpen} trades were already open` : '', cash ? `${cash} for lack of cash (no margin)` : ''].filter(Boolean);
  return parts.length ? `Skipped ${parts.join(' and ')}.` : '';
}

/** A curve for a chart: one point per time (the last one wins when trades close together), in time order. */
export function uniqueTimes(curve: [number, number][]): [number, number][] {
  const byTime = new Map<number, number>();
  for (const [t, v] of curve) byTime.set(t, v);
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]);
}
