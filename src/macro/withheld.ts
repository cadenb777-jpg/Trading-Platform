/**
 * Macro → Jobs market: taxes withheld from pay, day by day (helper 107, macro.withheld; engine/taxdesk.py). Pure and
 * tested (withheld.test.ts); drawn in withheldView.ts.
 *
 * The Daily Treasury Statement's "Taxes - Withheld Individual/FICA" deposits ($ millions per business day) are income
 * and payroll taxes taken from pay: a near real-time reading of total pay, out the next business day. Each window (the
 * last 20 and 60 business days) is set against the same number of business days ending on the same calendar date a
 * year earlier (paydays fall on dates such as the 1st and 15th, so the date lines them up; the first statement on or
 * after that date, within a week). Fiscal year to date against last fiscal year the same number of business days in
 * (fiscalAgoIndex; only when both years are covered from their first week). The 60-day growth is placed among every
 * day with one, and its typical day-to-day move is said, because weekday and holiday effects make single days noisy.
 * A desk convention, no paper cited; tax-law changes and bonus months move it too, which the words say. A reading.
 */
import { dayLabel } from './bankStress';
import { rounded } from './conditions';
import { sharePct } from './expectations';

export interface WithheldRow {
  date: string;
  /** $ millions withheld that day, month to date and fiscal year to date, as the statement prints them */
  today: number;
  mtd: number;
  fytd: number;
}

export const WINDOWS = [20, 60] as const;
/** The year-earlier statement must be within this many days after the same date (else that comparison is left out). */
export const MAX_GAP_DAYS = 7;

const DAY = 86_400_000;
const time = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);

/** The same calendar date a year earlier (29 February -> 28 February). */
export function yearEarlier(d: string): string {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  const dd = m === 2 && day === 29 ? 28 : day;
  return `${y - 1}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/** US government fiscal year of a date (October starts the next year's). */
export const fiscalYear = (d: string) => Number(d.slice(0, 4)) + (Number(d.slice(5, 7)) >= 10 ? 1 : 0);

/** Index of the first row on or after the same date a year earlier, within MAX_GAP_DAYS; null otherwise. On or after,
 * not before: when that date is a weekend or holiday, the statement before it would stop short of the payday deposits
 * the newest window includes (a Monday is then set against the Monday a year earlier). */
export function yearAgoIndex(dates: string[], i: number): number | null {
  const target = yearEarlier(dates[i]);
  let lo = 0;
  let hi = i - 1;
  let j = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] >= target) (j = mid), (hi = mid - 1);
    else lo = mid + 1;
  }
  if (j < 0 || time(dates[j]) - time(target) > MAX_GAP_DAYS * DAY) return null;
  return j;
}

/** The first week of a fiscal year: its first statement must fall in it, or the year isn't fully covered. */
const fiscalStart = (fy: number) => `${fy - 1}-10-07`;

/**
 * Index of the statement as many business days into the fiscal year before as the newest is into its own (the 4th
 * business day of fiscal 2026 against the 4th of fiscal 2025), so both totals cover the same number of days. Null when
 * either fiscal year isn't covered from its first week.
 */
export function fiscalAgoIndex(dates: string[], i: number): number | null {
  const fy = fiscalYear(dates[i]);
  let cur = i;
  while (cur > 0 && fiscalYear(dates[cur - 1]) === fy) cur--;
  if (dates[cur] > fiscalStart(fy)) return null;
  let prev = cur - 1;
  if (prev < 0 || fiscalYear(dates[prev]) !== fy - 1) return null;
  while (prev > 0 && fiscalYear(dates[prev - 1]) === fy - 1) prev--;
  if (dates[prev] > fiscalStart(fy - 1)) return null;
  const j = prev + (i - cur);
  return j < cur ? j : null;
}

export interface Window {
  days: number;
  /** $ millions over the window now and over the same number of days a year earlier */
  sum: number;
  sumAgo: number;
  growth: number;
}

export interface Withheld {
  date: string;
  /** the year-earlier statement compared with (null when there is none within a week) */
  agoDate: string | null;
  windows: Window[];
  fytd: number;
  /** last fiscal year's total the same number of business days in (null when either year isn't fully covered) */
  fytdAgo: number | null;
  fytdGrowth: number | null;
  /** 60-day growth on every day with one: how many were lower / higher than now (ties are neither), first day, range */
  days: number;
  lower: number;
  higher: number;
  since: string | null;
  low: number | null;
  high: number | null;
  /** the median size of the 60-day growth's move from one statement to the next (points) */
  dayMove: number | null;
  /** 60-day growth by day (for the sparkline) */
  history: { date: string; growth: number }[];
}

function windowAt(rows: WithheldRow[], dates: string[], i: number, n: number): Window | null {
  if (i < n - 1) return null;
  const j = yearAgoIndex(dates, i);
  if (j == null || j < n - 1) return null;
  let sum = 0;
  let sumAgo = 0;
  for (let k = 0; k < n; k++) (sum += rows[i - k].today), (sumAgo += rows[j - k].today);
  return sumAgo > 0 ? { days: n, sum, sumAgo, growth: (sum / sumAgo - 1) * 100 } : null;
}

export function withheld(input: WithheldRow[]): Withheld | null {
  const rows = input.filter((r) => [r.today, r.mtd, r.fytd].every(Number.isFinite)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (!rows.length) return null;
  const dates = rows.map((r) => r.date);
  const i = rows.length - 1;
  const j = yearAgoIndex(dates, i);
  const long = WINDOWS[WINDOWS.length - 1];
  const history: Withheld['history'] = [];
  for (let k = long - 1; k < rows.length; k++) {
    const w = windowAt(rows, dates, k, long);
    if (w) history.push({ date: dates[k], growth: w.growth });
  }
  const now = history.length && history[history.length - 1].date === dates[i] ? history[history.length - 1].growth : null;
  // places and the range are on the 60-day growth rounded as printed (1 decimal), so the words and the figure agree
  const printed = history.map((h) => rounded(h.growth, 1));
  const p = now == null ? null : rounded(now, 1);
  const moves = history.slice(1).map((h, k) => Math.abs(h.growth - history[k].growth)).sort((a, b) => a - b);
  const f = fiscalAgoIndex(dates, i);
  const fytdAgo = f == null ? null : rows[f].fytd;
  return {
    date: dates[i],
    agoDate: j == null ? null : dates[j],
    windows: WINDOWS.map((n) => windowAt(rows, dates, i, n)).filter((w): w is Window => w != null),
    fytd: rows[i].fytd,
    fytdAgo,
    fytdGrowth: fytdAgo ? (rows[i].fytd / fytdAgo - 1) * 100 : null,
    days: history.length,
    lower: p == null ? 0 : printed.filter((g) => g < p).length,
    higher: p == null ? 0 : printed.filter((g) => g > p).length,
    since: history.length ? history[0].date : null,
    low: printed.length ? Math.min(...printed) : null,
    high: printed.length ? Math.max(...printed) : null,
    dayMove: moves.length ? (moves.length % 2 ? moves[(moves.length - 1) / 2] : (moves[moves.length / 2 - 1] + moves[moves.length / 2]) / 2) : null,
    history,
  };
}

const pct1 = (v: number) => `${rounded(v, 1) > 0 ? '+' : rounded(v, 1) < 0 ? '−' : ''}${Math.abs(rounded(v, 1)).toFixed(1)}%`;
const billions = (m: number) => `$${(m / 1000).toFixed(1)} billion`;

export function withheldWords(x: Withheld): string {
  const long = x.windows.find((w) => w.days === WINDOWS[WINDOWS.length - 1]);
  const short = x.windows.find((w) => w.days === WINDOWS[0]);
  let t: string;
  if (long && x.agoDate) {
    t = `In the ${long.days} business days to ${dayLabel(x.date)}, ${billions(long.sum)} of income and payroll taxes was withheld from pay, ${pct1(long.growth)} on the same days a year earlier (to ${dayLabel(x.agoDate)}).`;
  } else {
    t = `The newest statement is for ${dayLabel(x.date)}; there is no statement within a week of the same date a year earlier to compare with.`;
  }
  if (short) t += ` Over the last ${short.days} business days: ${pct1(short.growth)}.`;
  if (x.fytdGrowth != null) t += ` Fiscal year to date: ${billions(x.fytd)}, ${pct1(x.fytdGrowth)} on the same number of business days a year earlier.`;
  if (long && x.days > 1 && x.since) {
    const from = `${new Date(`${x.since}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })} ${x.since.slice(0, 4)}`;
    // ties are neither higher nor lower, so the extremes are said as "no day was higher / lower"
    t += x.higher === 0 ? ` No day since ${from} was higher.` : x.lower === 0 ? ` No day since ${from} was lower.` : ` Higher than on ${sharePct(x.lower, x.days)}% of days since ${from}.`;
  }
  if (x.dayMove != null) t += ` The ${WINDOWS[WINDOWS.length - 1]}-day figure typically moves about ${x.dayMove.toFixed(1)} points from one day to the next, so a single day’s change means little.`;
  t += ' Changes in tax rates and bonus months move it too.';
  return t;
}
