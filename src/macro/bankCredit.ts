/**
 * Bank credit: two readings from free FRED data. Pure and tested (bankCredit.test.ts); drawn in bankCreditView.ts.
 *
 * Bank lending, week by week (Macro → Growth this quarter): loans and leases in bank credit at all commercial banks
 * (TOTLL, the Fed's weekly H.8, seasonally adjusted, from 1973). Growth over 52 weeks and the 13-week pace at a
 * yearly rate, each against the reading 364 / 91 days earlier (the nearest reading within 3 days, never an older one
 * across a gap); real growth = the 52-week growth minus the CPI's 12-month change for the newest CPI month at or before
 * the loan week, both as printed (1 decimal); a CPI month without its year-earlier reading is named, never filled.
 * Record: the 52-week growth in the last week before each NBER recession began and a year later (Bernanke and Blinder,
 * "Credit, Money, and Aggregate Demand", American Economic Review 78, 1988, on the credit channel). A reading.
 *
 * Commercial property loans behind (Bonds → Credit and reserves): the delinquency rate on commercial real estate loans
 * excluding farmland at all commercial banks (DRCRELEXFACBS, quarterly since 1991), its year change and place, beside
 * commercial property prices' change over a year (COMREPUSQ159N, Bank for International Settlements). The Fed's
 * Financial Stability Report watches both for banks' exposure to property. A reading.
 */
import { rounded } from './conditions';
import { sharePct, shiftMonths } from './expectations';
import { recessionStarts, type MonthPoint } from './sahm';

export type Point = MonthPoint;

const DAY = 86_400_000;
const time = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const clean = (xs: Point[]) => xs.filter((p) => Number.isFinite(p.value)).sort((a, b) => (a.time < b.time ? -1 : 1));

/** The reading `days` before `at` (the nearest within 3 days; a week is 7 days apart, so never the week next to it). */
export function readingBefore(byDay: Map<string, number>, at: string, days: number): { time: string; value: number } | null {
  const t = time(at) - days * DAY;
  for (const k of [0, 1, -1, 2, -2, 3, -3]) {
    const d = iso(t + k * DAY);
    const v = byDay.get(d);
    if (v != null) return { time: d, value: v };
  }
  return null;
}

const growth = (now: number, then: number) => (now / then - 1) * 100;

export interface LoanGrowth {
  week: string;
  /** dollars, billions (as FRED prints it) */
  level: number;
  /** percent over 52 weeks, and the 13-week pace at a yearly rate (null when the earlier reading is missing) */
  year: number | null;
  yearFrom: string | null;
  pace: number | null;
  /** real growth: the 52-week growth minus the CPI's 12-month change, both as printed; the CPI month used */
  real: number | null;
  cpi: number | null;
  cpiMonth: string | null;
  /** the CPI month that couldn't be used because a reading is missing (never filled) */
  cpiMissing: string | null;
  /** weeks with a 52-week growth, how many grew more slowly / faster than now (as printed), the first such week, median */
  weeks: number;
  slower: number;
  faster: number;
  since: string | null;
  median: number | null;
  low: number | null;
  high: number | null;
  /** 52-week growth in the last week before each NBER recession began, and the week a year later */
  record: { start: string; before: number; after: number | null }[];
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function loanGrowth(totll: Point[], cpi: Point[], usrec: Point[]): LoanGrowth | null {
  const xs = clean(totll);
  if (!xs.length) return null;
  const byDay = new Map(xs.map((p) => [p.time.slice(0, 10), p.value]));
  // 52-week growth for every week that has its year-earlier reading
  const yearly: { time: string; value: number }[] = [];
  for (const p of xs) {
    const a = readingBefore(byDay, p.time, 364);
    if (a) yearly.push({ time: p.time.slice(0, 10), value: growth(p.value, a.value) });
  }
  const last = xs[xs.length - 1];
  const week = last.time.slice(0, 10);
  const a = readingBefore(byDay, week, 364);
  const q = readingBefore(byDay, week, 91);
  const year = a ? growth(last.value, a.value) : null;
  // CPI: the newest month at or before the loan week, with its year-earlier month (by date, never filled)
  const c = new Map(clean(cpi).map((p) => [p.time.slice(0, 7), p.value]));
  const cpiMonths = [...c.keys()].filter((m) => m <= week.slice(0, 7)).sort();
  const cm = cpiMonths.length ? cpiMonths[cpiMonths.length - 1] : null;
  const cAgo = cm ? c.get(shiftMonths(cm, -12)) : undefined;
  const cpiChange = cm && cAgo != null ? growth(c.get(cm)!, cAgo) : null;
  const printed = yearly.map((y) => rounded(y.value, 1));
  const now = year == null ? null : rounded(year, 1);
  const record: LoanGrowth['record'] = [];
  for (const s of recessionStarts(usrec)) {
    const before = [...yearly].reverse().find((y) => y.time < s.slice(0, 10));
    // only the week just before the recession's first month, never one months older across a gap
    if (!before || time(s) - time(before.time) > 14 * DAY) continue;
    const later = yearly.find((y) => y.time >= iso(time(before.time) + 364 * DAY));
    record.push({ start: s, before: before.value, after: later && time(later.time) - time(before.time) <= 371 * DAY ? later.value : null });
  }
  return {
    week,
    level: last.value,
    year,
    yearFrom: a?.time ?? null,
    pace: q ? ((last.value / q.value) ** (364 / 91) - 1) * 100 : null,
    real: year != null && cpiChange != null ? rounded(rounded(year, 1) - rounded(cpiChange, 1), 1) : null,
    cpi: cpiChange,
    cpiMonth: cpiChange != null ? `${cm}-01` : null,
    cpiMissing: cm && cpiChange == null ? `${shiftMonths(cm, -12)}-01` : null,
    weeks: yearly.length,
    slower: now == null ? 0 : printed.filter((v) => v < now).length,
    faster: now == null ? 0 : printed.filter((v) => v > now).length,
    since: yearly[0]?.time ?? null,
    median: median(yearly.map((y) => y.value)),
    low: printed.length ? Math.min(...printed) : null,
    high: printed.length ? Math.max(...printed) : null,
    record,
  };
}

const pct1 = (v: number) => `${rounded(v, 1) < 0 ? '−' : ''}${Math.abs(rounded(v, 1)).toFixed(1)}%`;
const monthYear = (d: string) => new Date(`${d.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function loanGrowthWords(x: LoanGrowth, usrecLoaded: boolean): string {
  let t = `In the week to ${dayLabel(x.week)} US banks held $${(x.level / 1000).toFixed(2)} trillion of loans and leases`;
  if (x.year == null) return `${t}. There is no reading a year earlier to compare with.`;
  const yr = rounded(x.year, 1);
  t += yr === 0 ? ', unchanged on a year earlier' : `, ${yr < 0 ? 'down' : 'up'} ${pct1(Math.abs(x.year))} on a year earlier`;
  t += x.pace != null ? ` (over the last 13 weeks, a pace of ${pct1(x.pace)} a year).` : '.';
  if (x.real != null && x.cpiMonth) {
    const c = rounded(x.cpi!, 1);
    const prices = c === 0 ? 'the CPI was unchanged' : `the CPI ${c > 0 ? 'rose' : 'fell'} ${pct1(Math.abs(c))}`;
    t += ` After prices (${prices} over the year to ${monthYear(x.cpiMonth)}), that is ${x.real === 0 ? 'no real growth' : `${pct1(x.real)} real growth`}.`;
  }
  else if (x.cpiMissing) t += ` There is no real growth figure: FRED has no CPI for ${monthYear(x.cpiMissing)} (it isn’t estimated).`;
  if (x.weeks > 1 && x.since && x.median != null) {
    const from = x.since.slice(0, 4);
    t +=
      x.slower === 0
        ? ` The slowest of ${x.weeks} weeks since ${from} (median ${pct1(x.median)}).`
        : x.faster === 0
          ? ` The fastest of ${x.weeks} weeks since ${from} (median ${pct1(x.median)}).`
          : ` Faster than in ${sharePct(x.slower, x.weeks)}% of weeks since ${from} (median ${pct1(x.median)}).`;
  }
  if (!usrecLoaded) return `${t} The record around recessions needs the NBER recession dates (FRED USREC), which couldn’t be loaded right now.`;
  const both = x.record.filter((r) => r.after != null);
  if (x.record.length === 1) {
    const r = x.record[0];
    t += ` In the week before the recession that began in ${monthYear(r.start)}, loans had grown ${pct1(r.before)} over the year`;
    t += r.after == null ? '.' : `; a year later, ${pct1(r.after)}.`;
  } else if (x.record.length) {
    const vals = x.record.map((r) => r.before);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const slowed = both.filter((r) => rounded(r.after!, 1) < rounded(r.before, 1)).length;
    t += ` In the week before each of the ${x.record.length} recessions since ${x.record[0].start.slice(0, 4)} began, loans had grown ${pct1(lo)} to ${pct1(hi)} over the year (median ${pct1(median(vals)!)})`;
    t += both.length ? `, and growth was lower a year later in ${slowed} of ${both.length}` : '';
    // "slowed once they began" needs every case lower a year later; "not before" also needs every week before at or above
    // the median week (as printed)
    const allSlowed = both.length > 1 && slowed === both.length;
    const noneBefore = x.median != null && vals.every((v) => rounded(v, 1) >= rounded(x.median!, 1));
    t += allSlowed ? (noneBefore ? ': bank lending has slowed after recessions began, not before them.' : ': bank lending has slowed once recessions began.') : '.';
  }
  return t;
}

export interface CreLoans {
  quarter: string;
  rate: number;
  yearAgo: number | null;
  peak: { quarter: string; value: number };
  quarters: number;
  higher: number;
  since: string;
  /** commercial property prices' change over a year, the newest quarter (BIS); null when not loaded */
  prices: { quarter: string; change: number } | null;
}

export function creLoans(cre: Point[], prices: Point[]): CreLoans | null {
  const c = new Map(clean(cre).map((p) => [p.time.slice(0, 7), rounded(p.value, 2)]));
  const keys = [...c.keys()].sort();
  if (!keys.length) return null;
  const q = keys[keys.length - 1];
  const v = c.get(q)!;
  const hi = keys.reduce((b, k) => (c.get(k)! > c.get(b)! ? k : b), keys[0]);
  const p = clean(prices);
  const lp = p.length ? p[p.length - 1] : null;
  return {
    quarter: `${q}-01`,
    rate: v,
    yearAgo: c.get(shiftMonths(q, -12)) ?? null,
    peak: { quarter: `${hi}-01`, value: c.get(hi)! },
    quarters: keys.length,
    higher: keys.filter((k) => c.get(k)! > v).length,
    since: `${keys[0]}-01`,
    prices: lp ? { quarter: lp.time.slice(0, 10), change: lp.value } : null,
  };
}

export const quarterName = (d: string) => `Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1} ${d.slice(0, 4)}`;

export function creWords(x: CreLoans, pricesLoaded: boolean): string {
  let t = `In ${quarterName(x.quarter)}, ${x.rate.toFixed(2)}% of commercial real estate loans at US banks (offices, shops, flats and other property, not farmland) were 30 days or more past due or no longer earning interest`;
  if (x.yearAgo != null) {
    const d = rounded(x.rate - x.yearAgo, 2);
    t += d === 0 ? ', the same as a year earlier.' : `, ${d > 0 ? 'up' : 'down'} ${Math.abs(d).toFixed(2)} points from ${x.yearAgo.toFixed(2)}% a year earlier.`;
  } else t += '.';
  const from = x.since.slice(0, 4);
  if (x.quarters > 1)
    t +=
      x.higher === 0
        ? ` The highest of ${x.quarters} quarters since ${from}.`
        : ` ${sharePct(x.higher, x.quarters)}% of quarters since ${from} were higher; the highest was ${x.peak.value.toFixed(2)}% in ${quarterName(x.peak.quarter)}${x.peak.quarter === x.since ? ', when the series begins' : ''}.`;
  if (x.prices) {
    const c = rounded(x.prices.change, 1);
    t += c === 0 ? ` Commercial property prices were unchanged over the year to ${quarterName(x.prices.quarter)}.` : ` Commercial property prices were ${c < 0 ? 'down' : 'up'} ${Math.abs(c).toFixed(1)}% over the year to ${quarterName(x.prices.quarter)}.`;
  }
  else t += pricesLoaded ? ' FRED sent no commercial property price readings right now.' : ' Commercial property prices (FRED COMREPUSQ159N) couldn’t be loaded right now.';
  return t;
}
