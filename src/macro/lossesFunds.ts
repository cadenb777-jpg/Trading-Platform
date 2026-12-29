/**
 * Two readings from free FRED data. Pure and tested (lossesFunds.test.ts); drawn in lossesFundsView.ts.
 *
 * Card losses written off (Macro → Growth this quarter, after "Households behind on their cards"): the charge-off rate
 * on credit card loans at all commercial banks (CORCCACBS, quarterly, % of balances at an annual rate, seasonally
 * adjusted, from 1985), the losses banks actually take. Shown with its change over a year, its place among every
 * quarter, the peak, the delinquency rate of the same quarter (DRCCLACBS) and a record: the lag (0 to 4 quarters) at
 * which the yearly change in write-offs has followed the yearly change in late payments most closely (Pearson
 * correlation over every quarter with both). Yearly changes overlap, so the correlation is a description, not a test;
 * Gross and Souleles, "An Empirical Analysis of Personal Bankruptcy and Delinquency", Review of Financial Studies 15
 * (2002), on delinquency running ahead of default. A reading.
 *
 * Savers' cash in money funds against bank deposits (Bonds → Credit and reserves, after the deposits block): retail
 * money market funds (WRMFNS, weekly, billions, Federal Reserve H.6) against deposits at all commercial banks
 * (DPSACBW027SBOG, weekly, seasonally adjusted, H.8). Growth over 52 weeks of each (the reading 364 days earlier,
 * bankCredit.readingBefore; the two series are dated on different weekdays, so each fund week takes the deposit week
 * within 3 days), the gap funds - deposits as printed, its place among every week with both, and funds as a share of
 * deposits. Money funds draw cash out of deposits when banks pay less than market rates (Xiao, "Monetary Transmission
 * through Shadow Banks", Review of Financial Studies 33, 2020). A reading.
 */
import { pearson } from '../term/corr';
import { readingBefore } from './bankCredit';
import { dayLabel } from './bankStress';
import { rounded } from './conditions';
import { sharePct, shiftMonths } from './expectations';
import type { MonthPoint } from './sahm';
import { quarterLabel } from './slackCards';

export type Point = MonthPoint;

const monthOf = (iso: string) => iso.slice(0, 7);
const byMonth = (xs: Point[]) => new Map(xs.filter((p) => Number.isFinite(p.value)).map((p) => [monthOf(p.time), p.value]));
const day = (p: Point) => p.time.slice(0, 10);
const byDay = (xs: Point[]) => new Map(xs.filter((p) => Number.isFinite(p.value)).map((p) => [day(p), p.value]));

/** Lags tried, in quarters (write-offs following late payments). */
export const MAX_LAG = 4;
/** A neighbouring lag this close in correlation is said alongside the best: the data can't tell them apart. */
export const NEAR_R = 0.01;

export interface CardLosses {
  quarter: string;
  /** % of balances written off, at an annual rate, as FRED prints it (2 decimals) */
  rate: number;
  yearAgo: number | null;
  /** quarters loaded, how many had a lower / higher rate (ties are neither), the first quarter */
  quarters: number;
  lower: number;
  higher: number;
  since: string;
  peak: { quarter: string; rate: number };
  /** the delinquency rate of the same quarter, null when FRED has none for it */
  late: number | null;
  /** the lag whose yearly changes match best, with the correlation and the quarters it rests on */
  lag: { quarters: number; r: number; pairs: number; from: string } | null;
  /** the neighbouring lag when its correlation is within NEAR_R of the best (then the words give both), else null */
  nearLag: { quarters: number; r: number } | null;
  /** the delinquency rate's change over the year to the quarter `lag.quarters` before the newest (null at lag 0) */
  lateChange: { quarter: string; change: number } | null;
}

/** Yearly changes of a quarterly series keyed by month ('2026-07' -> value now minus 4 quarters before). */
const yearly = (m: Map<string, number>) => {
  const out = new Map<string, number>();
  for (const [k, v] of m) {
    const ago = m.get(shiftMonths(k, -12));
    if (ago != null) out.set(k, v - ago);
  }
  return out;
};

export function cardLosses(chargeOffs: Point[], delinquency: Point[]): CardLosses | null {
  const c = byMonth(chargeOffs);
  const keys = [...c.keys()].sort();
  if (!keys.length) return null;
  const q = keys[keys.length - 1];
  const rate = c.get(q)!;
  let peak = { quarter: keys[0], rate: c.get(keys[0])! };
  for (const k of keys) if (c.get(k)! > peak.rate) peak = { quarter: k, rate: c.get(k)! };
  const d = byMonth(delinquency);
  const dc = yearly(c);
  const dd = yearly(d);
  let lag: CardLosses['lag'] = null;
  const rs = new Map<number, number>();
  for (let L = 0; L <= MAX_LAG; L++) {
    const a: number[] = [];
    const b: number[] = [];
    let from: string | null = null;
    for (const k of [...dc.keys()].sort()) {
      const late = dd.get(shiftMonths(k, -3 * L));
      if (late == null) continue;
      a.push(dc.get(k)!);
      b.push(late);
      from ??= k;
    }
    const r = pearson(a, b);
    if (r != null) rs.set(L, r);
    // ties keep the shorter lag
    if (r != null && from && (!lag || r > lag.r)) lag = { quarters: L, r, pairs: a.length, from: `${from}-01` };
  }
  let nearLag: CardLosses['nearLag'] = null;
  if (lag) {
    for (const L of [lag.quarters - 1, lag.quarters + 1]) {
      const r = rs.get(L);
      if (r != null && lag.r - r <= NEAR_R && (!nearLag || r > nearLag.r)) nearLag = { quarters: L, r };
    }
  }
  const lq = lag && lag.quarters > 0 ? shiftMonths(q, -3 * lag.quarters) : null;
  const lc = lq ? dd.get(lq) : undefined;
  return {
    quarter: `${q}-01`,
    rate,
    yearAgo: c.get(shiftMonths(q, -12)) ?? null,
    quarters: keys.length,
    lower: keys.filter((k) => c.get(k)! < rate).length,
    higher: keys.filter((k) => c.get(k)! > rate).length,
    since: `${keys[0]}-01`,
    peak: { quarter: `${peak.quarter}-01`, rate: peak.rate },
    late: d.get(q) ?? null,
    lag,
    nearLag,
    lateChange: lq && lc != null ? { quarter: `${lq}-01`, change: lc } : null,
  };
}

const move = (v: number, unit: string) => {
  const r = rounded(v, 2);
  return r === 0 ? 'unchanged' : `${r > 0 ? 'up' : 'down'} ${Math.abs(r).toFixed(2)} ${unit}`;
};
const quartersWord = (n: number) => (n === 1 ? 'a quarter' : `${n} quarters`);

export function cardLossesWords(x: CardLosses, lateLoaded: boolean): string {
  let t = `In ${quarterLabel(x.quarter)} US banks wrote off credit card loans at an annual rate of ${x.rate.toFixed(2)}% of balances`;
  if (x.yearAgo != null) {
    const r = rounded(x.rate - x.yearAgo, 2);
    t += r === 0 ? ', the same as a year earlier.' : `, ${move(r, 'points')} from ${x.yearAgo.toFixed(2)}% a year earlier.`;
  } else t += '.';
  const from = x.since.slice(0, 4);
  if (x.quarters > 1) {
    if (x.higher === 0) t += ` The highest of ${x.quarters} quarters since ${from}.`;
    else if (x.lower === 0) t += ` The lowest of ${x.quarters} quarters since ${from}.`;
    else t += ` Higher than in ${sharePct(x.lower, x.quarters)}% of quarters since ${from}; the peak was ${x.peak.rate.toFixed(2)}% in ${quarterLabel(x.peak.quarter)}.`;
  }
  if (!lateLoaded) return `${t} The comparison with late payments needs the card delinquency rate (FRED DRCCLACBS), which couldn’t be loaded right now.`;
  if (x.late != null) t += ` ${x.late.toFixed(2)}% of card balances were 30 days or more late the same quarter.`;
  if (x.lag) {
    const r = x.lag.r.toFixed(2);
    if (x.nearLag) {
      // two neighbouring lags the data can't tell apart: both are said, shorter first
      const [a, b] = [x.lag, x.nearLag].sort((p, q2) => p.quarters - q2.quarters);
      const span = a.quarters === 0 ? 'over the same year or a quarter earlier' : `${a.quarters} to ${b.quarters} quarters earlier`;
      t += ` Since ${x.lag.from.slice(0, 4)}, the yearly change in write-offs has followed the change in late payments ${span} about equally closely (correlations ${a.r.toFixed(2)} and ${b.r.toFixed(2)} over about ${x.lag.pairs} quarters).`;
    } else t += x.lag.quarters === 0
      ? ` Since ${x.lag.from.slice(0, 4)}, the yearly change in write-offs has moved most closely with the change in late payments over the same year (correlation ${r} over ${x.lag.pairs} quarters).`
      : ` Since ${x.lag.from.slice(0, 4)}, the yearly change in write-offs has followed the change in late payments ${quartersWord(x.lag.quarters)} earlier most closely (correlation ${r} over ${x.lag.pairs} quarters).`;
    if (x.lateChange) t += ` Late payments were ${move(x.lateChange.change, 'points')} over the year to ${quarterLabel(x.lateChange.quarter)}.`;
    t += ' A record, not a forecast.';
  }
  return t;
}

export interface FundsVsDeposits {
  week: string;
  /** billions of dollars, as FRED prints them */
  funds: number;
  depositWeek: string;
  deposits: number;
  funds52: number | null;
  deposits52: number | null;
  /** funds - deposits over 52 weeks, both as printed (1 decimal); above zero, savers' cash grows faster outside banks */
  gap: number | null;
  /** weeks with both growths, how many had a lower / higher gap (ties are neither), the first one, the range */
  weeks: number;
  lower: number;
  higher: number;
  since: string | null;
  low: number | null;
  high: number | null;
  /** money funds as % of deposits now and a year earlier */
  share: number;
  shareYearAgo: number | null;
}

export function fundsVsDeposits(retailFunds: Point[], bankDeposits: Point[]): FundsVsDeposits | null {
  const f = byDay(retailFunds);
  const dep = byDay(bankDeposits);
  const weeks = [...f.keys()].sort();
  const pair = (w: string) => {
    const d = readingBefore(dep, w, 0);
    if (!d) return null;
    const fa = readingBefore(f, w, 364);
    const da = readingBefore(dep, d.time, 364);
    return {
      d,
      f52: fa ? (f.get(w)! / fa.value - 1) * 100 : null,
      d52: da ? (d.value / da.value - 1) * 100 : null,
      shareAgo: fa && da ? (fa.value / da.value) * 100 : null,
    };
  };
  const gapOf = (a: number, b: number) => rounded(rounded(a, 1) - rounded(b, 1), 1);
  const gaps: number[] = [];
  let first: string | null = null;
  let last: string | null = null;
  for (const w of weeks) {
    const p = pair(w);
    if (!p) continue;
    last = w;
    if (p.f52 == null || p.d52 == null) continue;
    gaps.push(gapOf(p.f52, p.d52));
    first ??= w;
  }
  if (!last) return null;
  const p = pair(last)!;
  const gap = p.f52 != null && p.d52 != null ? gapOf(p.f52, p.d52) : null;
  const funds = f.get(last)!;
  return {
    week: last,
    funds,
    depositWeek: p.d.time,
    deposits: p.d.value,
    funds52: p.f52,
    deposits52: p.d52,
    gap,
    weeks: gaps.length,
    lower: gap == null ? 0 : gaps.filter((g) => g < gap).length,
    higher: gap == null ? 0 : gaps.filter((g) => g > gap).length,
    since: first,
    low: gaps.length ? Math.min(...gaps) : null,
    high: gaps.length ? Math.max(...gaps) : null,
    share: (funds / p.d.value) * 100,
    shareYearAgo: p.shareAgo,
  };
}

const pct1 = (v: number) => `${rounded(v, 1) > 0 ? '+' : rounded(v, 1) < 0 ? '−' : ''}${Math.abs(rounded(v, 1)).toFixed(1)}%`;
const trillions = (bn: number) => `$${(bn / 1000).toFixed(2)} trillion`;

export function fundsWords(x: FundsVsDeposits): string {
  let t = `On ${dayLabel(x.week)} savers held ${trillions(x.funds)} in retail money market funds`;
  t += x.funds52 != null ? ` (${pct1(x.funds52)} on a year)` : '';
  t += `, against ${trillions(x.deposits)} in deposits at US commercial banks (week to ${dayLabel(x.depositWeek)}`;
  t += x.deposits52 != null ? `, ${pct1(x.deposits52)}).` : ').';
  if (x.gap != null) {
    const g = Math.abs(x.gap).toFixed(1);
    t += x.gap === 0 ? ' Both grew at the same pace.' : x.gap > 0 ? ` Money funds grew ${g} points faster than deposits.` : ` Money funds grew ${g} points more slowly than deposits.`;
    if (x.weeks > 1 && x.since) {
      const from = x.since.slice(0, 4);
      t += x.higher === 0 ? ` No week since ${from} had money funds further ahead.` : ` ${sharePct(x.higher, x.weeks)}% of weeks since ${from} had money funds further ahead.`;
    }
  } else t += ' There is no reading a year earlier for both to compare.';
  t += ` Retail money funds equal ${x.share.toFixed(1)}% of bank deposits`;
  t += x.shareYearAgo != null ? `, against ${x.shareYearAgo.toFixed(1)}% a year earlier.` : '.';
  return t;
}
