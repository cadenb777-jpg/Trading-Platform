/**
 * How your invested holdings have done: the plain sentence and the detail rows for the Account page's Performance
 * panel, from helper performance.account (engine/performance.py). Pure; tested in performance.test.ts.
 */
export interface PerformanceReport {
  empty?: boolean;
  why?: string;
  from: string;
  to: string;
  days: number;
  twr: number;
  twrYearly: number | null;
  mwr: number | null;
  mwrIsYearly: boolean;
  maxDrawdown: number;
  startValue: number;
  endValue: number;
  moneyIn: number;
  moneyOut: number;
  dividends: number;
  gain: number;
  contributions: { symbol: string; gain: number; share: number | null }[];
  line: [string, number][];
  benchmark?: { symbol: string; twr: number; twrYearly: number | null; line: [string, number][] };
  note: string;
  sources: string[];
  unpriced: string[];
}

const pct = (v: number | null | undefined, digits = 1) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(digits)}%`);
const usd = (v: number) => (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** The one sentence for the Simple view: the return, the comparison, the period. */
export function performanceSentence(r: PerformanceReport): string {
  const mine = `Your invested holdings returned ${pct(r.twr)} since ${day(r.from)}`;
  if (!r.benchmark) return `${mine}.`;
  // the same rounding as the figures shown, so the words never contradict them
  const shown = Math.round((r.twr - r.benchmark.twr) * 1000) / 10;
  const vs = shown === 0 ? 'about the same as' : shown > 0 ? `${shown.toFixed(1)} points ahead of` : `${Math.abs(shown).toFixed(1)} points behind`;
  return `${mine}: ${vs} the S&P 500 (SPY ${pct(r.benchmark.twr)}).`;
}

/** The detail rows (label, value, explanation) for the Details fold. */
export function performanceRows(r: PerformanceReport): { label: string; value: string; tip: string }[] {
  return [
    { label: 'Time-weighted return', value: pct(r.twr, 2), tip: 'How the investments did, leaving out when money went in or out (the standard way funds report returns).' },
    ...(r.twrYearly != null ? [{ label: 'Time-weighted, per year', value: pct(r.twrYearly, 2), tip: 'The same, as a yearly rate.' }] : []),
    { label: r.mwrIsYearly ? 'Money-weighted return, per year' : 'Money-weighted return', value: pct(r.mwr, 2), tip: 'What your own money earned, timing included: buying more just before a rise lifts it, just before a fall lowers it.' },
    ...(r.benchmark ? [{ label: 'S&P 500 (SPY) same days', value: pct(r.benchmark.twr, 2), tip: 'SPY with its dividends, over exactly the same days.' }] : []),
    { label: 'Largest fall from a high', value: pct(r.maxDrawdown, 1), tip: 'The biggest drop of the time-weighted line from its own peak in this period.' },
    { label: 'Gain in dollars', value: usd(r.gain), tip: 'Price changes on the shares held each day, plus dividends.' },
    { label: 'Dividends', value: usd(r.dividends), tip: 'Cash dividends on the shares held on each ex-date (Yahoo).' },
    { label: 'Money put in / taken out', value: `${usd(r.moneyIn)} / ${usd(r.moneyOut)}`, tip: 'Shares added or removed, valued at that day’s close.' },
  ];
}

/** The biggest contributors, best and worst, for the table (at most n each). */
export function topContributors(r: PerformanceReport, n = 5): { best: PerformanceReport['contributions']; worst: PerformanceReport['contributions'] } {
  const sorted = [...r.contributions].sort((a, b) => b.gain - a.gain);
  return { best: sorted.filter((c) => c.gain > 0).slice(0, n), worst: sorted.filter((c) => c.gain < 0).reverse().slice(0, n) };
}
