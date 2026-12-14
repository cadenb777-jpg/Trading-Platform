/**
 * Bonds → Credit and reserves: two weekly bank-stress readings from free FRED data (the Fed's H.8 and H.4.1). Pure and
 * tested (bankStress.test.ts); drawn in bankStressView.ts.
 *
 * Deposits at small banks against large banks: deposits at small domestically chartered commercial banks
 * (DPSSCBW027SBOG) and at large ones (DPSLCBW027SBOG), weekly, seasonally adjusted. Growth over 52 and 4 weeks against
 * the reading 364 / 28 days earlier (bankCredit.readingBefore), the gap small - large over 52 weeks as printed, its place
 * among every week with both, and the worst 4 weeks small banks have had. Deposits leaving small banks for big ones was
 * the first sign of the March 2023 regional bank failures; Drechsler, Savov and Schnabl, "The Deposits Channel of
 * Monetary Policy", Quarterly Journal of Economics 132 (2017), on deposits moving as rates rise. A reading.
 *
 * The discount window: primary credit the Fed has lent to banks (WLCFLPCL, Wednesday level, millions of dollars, from
 * 2002-12-18), its change over 4 weeks, its place among every week, and the highest week of each separate episode (peaks
 * at least two years apart). Banks avoid it for fear of looking weak, so a rise is a strong signal (Armantier, Ghysels,
 * Sarkar and Shrader, "Discount Window Stigma during the 2007-2008 Financial Crisis", Journal of Financial Economics 118,
 * 2015). A reading.
 */
import { readingBefore } from './bankCredit';
import { rounded } from './conditions';
import { sharePct } from './expectations';
import type { MonthPoint } from './sahm';

export type Point = MonthPoint;

const DAY = 86_400_000;
const day = (p: Point) => p.time.slice(0, 10);
const time = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const byDay = (xs: Point[]) => new Map(xs.filter((p) => Number.isFinite(p.value)).map((p) => [day(p), p.value]));
const growth = (m: Map<string, number>, at: string, days: number) => {
  const a = readingBefore(m, at, days);
  return a ? (m.get(at)! / a.value - 1) * 100 : null;
};

export interface DepositGap {
  week: string;
  /** billions of dollars, as FRED prints them */
  small: number;
  large: number;
  small52: number | null;
  large52: number | null;
  small4: number | null;
  large4: number | null;
  /** small - large over 52 weeks, both as printed (1 decimal) */
  gap: number | null;
  /** weeks with both 52-week growths, how many had a lower (worse for small banks) / higher gap, the first one */
  weeks: number;
  lower: number;
  higher: number;
  since: string | null;
  low: number | null;
  high: number | null;
  /** small banks' worst 4-week change on record, and large banks' over the same 4 weeks */
  worst: { week: string; small: number; large: number } | null;
  /** the first week with both 4-week changes (where the worst-weeks search starts) */
  worstSince: string | null;
}

export function depositGap(smallBanks: Point[], largeBanks: Point[]): DepositGap | null {
  const s = byDay(smallBanks);
  const l = byDay(largeBanks);
  const both = [...s.keys()].filter((d) => l.has(d)).sort();
  if (!both.length) return null;
  const week = both[both.length - 1];
  const gaps: number[] = [];
  let first: string | null = null;
  for (const d of both) {
    const a = growth(s, d, 364);
    const b = growth(l, d, 364);
    if (a == null || b == null) continue;
    gaps.push(rounded(rounded(a, 1) - rounded(b, 1), 1));
    first ??= d;
  }
  let worst: DepositGap['worst'] = null;
  let worstSince: string | null = null;
  // only weeks where both series have their 4-weeks-earlier reading: the small-bank series starts years before the
  // large one, and its first weeks of the split (April 1985) are a break, not a run
  for (const d of both) {
    const g = growth(s, d, 28);
    const lg = growth(l, d, 28);
    if (g == null || lg == null) continue;
    worstSince ??= d;
    if (!worst || g < worst.small) worst = { week: d, small: g, large: lg };
  }
  const small52 = growth(s, week, 364);
  const large52 = growth(l, week, 364);
  const gap = small52 != null && large52 != null ? rounded(rounded(small52, 1) - rounded(large52, 1), 1) : null;
  return {
    week,
    small: s.get(week)!,
    large: l.get(week)!,
    small52,
    large52,
    small4: growth(s, week, 28),
    large4: growth(l, week, 28),
    gap,
    weeks: gaps.length,
    lower: gap == null ? 0 : gaps.filter((g) => g < gap).length,
    higher: gap == null ? 0 : gaps.filter((g) => g > gap).length,
    since: first,
    low: gaps.length ? Math.min(...gaps) : null,
    high: gaps.length ? Math.max(...gaps) : null,
    worst,
    worstSince,
  };
}

const pct1 = (v: number) => `${rounded(v, 1) > 0 ? '+' : rounded(v, 1) < 0 ? '−' : ''}${Math.abs(rounded(v, 1)).toFixed(1)}%`;
const trillions = (bn: number) => `$${(bn / 1000).toFixed(2)} trillion`;
export const dayLabel = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function depositWords(x: DepositGap): string {
  let t = `In the week to ${dayLabel(x.week)} deposits at small US banks were ${trillions(x.small)}`;
  t += x.small52 != null ? ` (${pct1(x.small52)} on a year)` : '';
  t += ` and at large banks ${trillions(x.large)}`;
  t += x.large52 != null ? ` (${pct1(x.large52)}).` : '.';
  if (x.gap != null) {
    const g = Math.abs(x.gap).toFixed(1);
    t += x.gap === 0 ? ' Both grew at the same pace.' : x.gap < 0 ? ` Small banks’ deposits grew ${g} points more slowly.` : ` Small banks’ deposits grew ${g} points faster.`;
    if (x.weeks > 1 && x.since) {
      const from = x.since.slice(0, 4);
      t += x.lower === 0 ? ` No week since ${from} had small banks further behind.` : ` ${sharePct(x.lower, x.weeks)}% of weeks since ${from} had small banks further behind.`;
    }
  } else t += ' There is no reading a year earlier for both to compare.';
  if (x.small4 != null && x.large4 != null) t += ` Over the last 4 weeks: small ${pct1(x.small4)}, large ${pct1(x.large4)}.`;
  if (x.worst) t += ` Small banks’ worst 4 weeks since ${(x.worstSince ?? x.worst.week).slice(0, 4)} ended ${dayLabel(x.worst.week)}: ${pct1(x.worst.small)} (large banks ${pct1(x.worst.large)}).`;
  return t;
}

/** The Fed began urging banks to use the discount window (cutting its rate to the top of the target range) on
 * 2020-03-15; weeks since then are ranked on their own too, since use before carried more stigma. */
export const WINDOW_POLICY = '2020-03-18';

export interface DiscountWindow {
  week: string;
  /** millions of dollars, as FRED prints them */
  amount: number;
  fourWeeksAgo: number | null;
  /** every week loaded: how many were lower / higher than now (ties are neither), the first week */
  weeks: number;
  lower: number;
  higher: number;
  since: string;
  /** the same over weeks from WINDOW_POLICY on (zero weeks when the history doesn't reach it) */
  recentWeeks: number;
  recentLower: number;
  /** the highest week of each past episode (peaks at least two years apart, and two years from now) */
  peaks: { week: string; amount: number }[];
}

/** Peaks of separate episodes: the highest week, then the highest at least `gapDays` from every peak already taken. */
export function episodePeaks(xs: { week: string; amount: number }[], count: number, gapDays = 730): { week: string; amount: number }[] {
  const out: { week: string; amount: number }[] = [];
  for (const x of [...xs].sort((a, b) => b.amount - a.amount)) {
    if (out.length >= count || x.amount <= 0) break;
    if (out.every((p) => Math.abs(time(p.week) - time(x.week)) >= gapDays * DAY)) out.push(x);
  }
  return out;
}

export function discountWindow(primary: Point[]): DiscountWindow | null {
  const m = byDay(primary);
  const weeks = [...m.keys()].sort();
  if (!weeks.length) return null;
  const week = weeks[weeks.length - 1];
  const amount = m.get(week)!;
  const recent = weeks.filter((w) => w >= WINDOW_POLICY);
  return {
    week,
    amount,
    fourWeeksAgo: readingBefore(m, week, 28)?.value ?? null,
    weeks: weeks.length,
    lower: weeks.filter((w) => m.get(w)! < amount).length,
    higher: weeks.filter((w) => m.get(w)! > amount).length,
    since: weeks[0],
    recentWeeks: weeks[0] <= WINDOW_POLICY ? recent.length : 0,
    recentLower: recent.filter((w) => m.get(w)! < amount).length,
    // past episodes only: weeks within two years of now belong to today's episode
    peaks: episodePeaks(
      weeks.filter((w) => time(week) - time(w) >= 730 * DAY).map((w) => ({ week: w, amount: m.get(w)! })),
      2,
    ),
  };
}

export const billions = (m: number) => `$${(m / 1000).toFixed(1)} billion`;

export function windowWords(x: DiscountWindow): string {
  let t = `In the week to ${dayLabel(x.week)} banks owed the Fed ${billions(x.amount)} borrowed through the discount window (primary credit)`;
  if (x.fourWeeksAgo != null) {
    const d = rounded((x.amount - x.fourWeeksAgo) / 1000, 1);
    t += d === 0 ? ', about the same as 4 weeks earlier.' : `, ${d > 0 ? 'up' : 'down'} $${Math.abs(d).toFixed(1)} billion from 4 weeks earlier.`;
  } else t += '.';
  const from = x.since.slice(0, 4);
  if (x.weeks > 1) {
    if (x.higher === 0) t += ` The highest of ${x.weeks} weeks since ${from}.`;
    else if (x.lower === 0) t += ` No week since ${from} was lower.`;
    else {
      t += ` Higher than in ${sharePct(x.lower, x.weeks)}% of weeks since ${from}`;
      t += x.recentWeeks > 1 ? ` and ${sharePct(x.recentLower, x.recentWeeks)}% since March 2020, when the Fed began urging banks to use it.` : '.';
    }
  }
  if (x.peaks.length === 1) t += ` The biggest past episode peaked at ${billions(x.peaks[0].amount)} (${dayLabel(x.peaks[0].week)}).`;
  else if (x.peaks.length) t += ` The biggest past episodes peaked at ${x.peaks.map((p) => `${billions(p.amount)} (${dayLabel(p.week)})`).join(' and ')}.`;
  return t;
}
