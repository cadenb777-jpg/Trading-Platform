/**
 * Macro → Inflation expected, two more blocks. Pure and tested (inflationParts.test.ts); drawn in inflationPartsView.ts
 * from FRED through macro.series raw. No helper change.
 *
 * What the 10-year yield is made of: the Cleveland Fed's model (the one behind EXPINF*; Haubrich, Pennacchi and
 * Ritchken, "Inflation Expectations, Real Rates, and Risk Premia: Evidence from Inflation Swaps", Review of Financial
 * Studies 25, 2012) splits a nominal Treasury yield into the expected real rate (REAINTRATREARAT10Y, which carries the
 * real risk premium), expected inflation (EXPINF10YR) and the inflation risk premium. FRED doesn't carry the premium, so
 * it is shown as the rest: the 10-year Treasury yield (DGS10) minus the two published parts. The rest also holds the
 * gap between the model's zero-coupon yield and the par yield DGS10 quotes, and whatever the model doesn't fit, and is
 * named that way. The yield used is the last daily reading in the month before the estimate (the estimate for a month
 * is built from data before it): measured over 1982-2026, the rest moved by a median 0.10 points a month on that day
 * against 0.17 with the monthly average (GS10), so it is the day the model fits. Months are only compared when that
 * day falls in the month before (a gap in the yields never borrows an older day). The 10-year TIPS yield (DFII10) on the
 * same day minus the model's real rate is mostly the extra yield TIPS pay for being harder to trade (D'Amico, Kim and
 * Wei, "Tips from TIPS", Journal of Financial and Quantitative Analysis 53, 2018).
 *
 * Households against markets: the University of Michigan's median expected price change over the next 12 months
 * (MICH; FRED shows it a month late by agreement with the source) against the model's 1-year (EXPINF1YR), the same
 * month, and the CPI's actual 12-month change (CPIAUCSL index levels looked up by date: BLS published no October 2025
 * CPI, so a rate needing it is left out and named, never filled). Its record: each month's household and model figure
 * against the CPI change over the following 12 months, as the median miss and how often households were closer
 * (Coibion and Gorodnichenko, "Is the Phillips Curve Alive and Well after All? Inflation Expectations and the Missing
 * Disinflation", American Economic Journal: Macroeconomics 7, 2015). Readings, not signals.
 */
import { rounded, signed } from './conditions';
import { monthLabel as month, sharePct, shiftMonths } from './expectations';
import type { MonthPoint } from './sahm';

export type Point = MonthPoint;

const monthOf = (iso: string) => iso.slice(0, 7);
const finite = (xs: Point[]) => xs.filter((p) => Number.isFinite(p.value));
const byMonth = (xs: Point[]) => new Map(finite(xs).map((p) => [monthOf(p.time), p.value]));

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Within the last 6 calendar days of its month: a month's last trading day always is (a weekend plus a holiday
 * moves it back 3 days at most), so a reading earlier than that means the series stops mid-month. */
export function nearMonthEnd(iso: string): boolean {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d > days - 6;
}

/** The last reading of each calendar month ('2026-10' -> Oct 30's point), daily series in any order; a month whose
 * last reading isn't near its end (a saved copy or a feed that stops mid-month) is left out. */
export function lastOfMonth(daily: Point[]): Map<string, Point> {
  const out = new Map<string, Point>();
  for (const p of finite(daily)) {
    const k = monthOf(p.time);
    const was = out.get(k);
    if (!was || p.time > was.time) out.set(k, p);
  }
  for (const [k, p] of out) if (!nearMonthEnd(p.time)) out.delete(k);
  return out;
}

/** Where a figure sits among the others: how many were lower and higher (ties are neither), the median, the count. */
export interface Standing {
  /** the figure itself, unrounded */
  value: number;
  months: number;
  lower: number;
  higher: number;
  typical: number | null;
  since: string;
}

function standing(pairs: [string, number][], value: number): Standing {
  const xs = pairs.map(([, v]) => v);
  return { value, months: xs.length, lower: xs.filter((v) => v < value).length, higher: xs.filter((v) => v > value).length, typical: median(xs), since: pairs[0][0] };
}

export interface Makeup {
  /** the model's month ('2026-11-01') and the day of the yield it is set against ('2026-10-30') */
  month: string;
  day: string;
  /** the parts as printed (2 decimals): yield = real + expected + rest exactly */
  nominal: number;
  real: number;
  expected: number;
  rest: number;
  /** the rest over every month compared (raw values) */
  history: Standing;
  /** the 10-year TIPS yield the same day and its gap over the model's real rate (as printed), with its history */
  tips: { value: number; gap: number; history: Standing } | null;
  /** the model's 1-year expected real rate for the same month (null when FRED has none) */
  real1: number | null;
}

const r2 = (v: number) => rounded(v, 2);

/** The newest model month with a real rate, expected inflation and a yield on the last day of the month before. */
export function makeup(real10: Point[], expected10: Point[], yield10: Point[], tips10: Point[], real1: Point[]): Makeup | null {
  const real = byMonth(real10);
  const exp = byMonth(expected10);
  const ylast = lastOfMonth(yield10);
  const tlast = lastOfMonth(tips10);
  const rests: [string, number][] = [];
  const gaps: [string, number][] = [];
  for (const m of [...real.keys()].sort()) {
    const prev = shiftMonths(m, -1);
    const y = ylast.get(prev);
    const e = exp.get(m);
    if (y && e != null) rests.push([`${m}-01`, y.value - real.get(m)! - e]);
    const t = tlast.get(prev);
    if (t) gaps.push([`${m}-01`, t.value - real.get(m)!]);
  }
  if (!rests.length) return null;
  const [mIso] = rests[rests.length - 1];
  const m = monthOf(mIso);
  const y = ylast.get(shiftMonths(m, -1))!;
  const nominal = r2(y.value);
  const realV = r2(real.get(m)!);
  const expected = r2(exp.get(m)!);
  const t = tlast.get(shiftMonths(m, -1));
  const tipsGap = t ? r2(r2(t.value) - realV) : null;
  return {
    month: mIso,
    day: y.time,
    nominal,
    real: realV,
    expected,
    rest: r2(nominal - realV - expected),
    history: standing(rests, rests[rests.length - 1][1]),
    tips: t && tipsGap != null ? { value: r2(t.value), gap: tipsGap, history: standing(gaps, t.value - real.get(m)!) } : null,
    real1: byMonth(real1).get(m) ?? null,
  };
}

/** Bar geometry for parts that add up (pure): each part from the running total to the next, so a negative part runs
 * back over the one before it. lo/hi = the scale (zero always in it). */
export function stackParts(parts: { label: string; value: number }[]): { segs: { label: string; value: number; from: number; to: number }[]; lo: number; hi: number } {
  let run = 0;
  const segs = parts.map((p) => {
    const from = run;
    run += p.value;
    return { ...p, from, to: run };
  });
  const ends = segs.flatMap((s) => [s.from, s.to]);
  return { segs, lo: Math.min(0, ...ends), hi: Math.max(0, ...ends) };
}

const pc2 = (v: number) => `${signed(v, 2)}%`;
const pts = (v: number) => `${signed(Math.abs(v), 2)} points`;
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Where the rest (or a gap) sits in its own history, in words: "as in most months" / "higher than in 83% of months". */
function standingWords(s: Standing, digits = 2): string {
  const from = s.since.slice(0, 4);
  if (s.months < 2) return '';
  const hi = sharePct(s.lower, s.months);
  const lo = sharePct(s.higher, s.months);
  const typ = s.typical == null ? '' : ` (median ${signed(s.typical, digits)})`;
  if (s.higher === 0 && s.lower === 0) return ` The same as in the other ${s.months === 2 ? 'month' : `${s.months - 1} months`} since ${from}.`;
  if (s.higher === 0) return ` The highest of ${s.months} months since ${from}${typ}.`;
  if (s.lower === 0) return ` The lowest of ${s.months} months since ${from}${typ}.`;
  return s.value >= (s.typical ?? s.value) ? ` Higher than in ${hi}% of months since ${from}${typ}.` : ` Lower than in ${lo}% of months since ${from}${typ}.`;
}

export function makeupWords(x: Makeup): string {
  let t = `For ${month(x.month)} the Cleveland Fed’s model splits the 10-year Treasury yield of ${pc2(x.nominal)} (${day(x.day)}, the last trading day before the estimate) into an expected real rate of ${pc2(x.real)} and expected inflation of ${pc2(x.expected)}.`;
  t +=
    x.rest === 0
      ? ' Nothing is left over for the inflation risk premium.'
      : ` ${x.rest > 0 ? 'That leaves' : 'The two parts come to more than the yield by'} ${pts(x.rest)}${x.rest > 0 ? ' for the inflation risk premium and what the model doesn’t fit' : ': the inflation risk premium is negative or the model doesn’t fit this month'}.`;
  t += standingWords(x.history);
  if (x.tips) {
    const g = x.tips.gap;
    t +=
      g === 0
        ? ` The 10-year TIPS yield that day, ${pc2(x.tips.value)}, matched the model’s real rate.`
        : ` The 10-year TIPS yield that day, ${pc2(x.tips.value)}, was ${pts(g)} ${g > 0 ? 'above' : 'below'} the model’s real rate${g > 0 ? ', mostly the extra yield TIPS pay for being harder to trade' : ''}.`;
  }
  if (x.real1 != null) t += ` Over the next year alone, the model expects a real rate of ${pc2(x.real1)}.`;
  return t;
}

/** The CPI's 12-month change to a month from index levels looked up by date; `missing` names an absent month. */
export function yearOver(levels: Map<string, number>, m: string): { value: number | null; missing: string | null } {
  const now = levels.get(m);
  const before = levels.get(shiftMonths(m, -12));
  if (now == null) return { value: null, missing: `${m}-01` };
  if (before == null) return { value: null, missing: `${shiftMonths(m, -12)}-01` };
  return { value: (now / before - 1) * 100, missing: null };
}

export interface Households {
  month: string;
  /** households' and the model's expected inflation for the next 12 months and the gap (households - model), all to
   * 1 decimal as printed (the survey is published to 1 decimal) */
  survey: number;
  model: number;
  gap: number;
  history: Standing;
  /** the CPI's actual 12-month change to the same month (null + the missing month when it can't be worked out; pending
   * = that month is newer than the CPI's newest, so not published yet rather than never) */
  cpi: number | null;
  cpiMissing: string | null;
  cpiPending: boolean;
  /** each month's figures against the CPI change over the next 12 months (null when no month has both ends); skipped =
   * months inside since..until left out because the CPI at one end is missing */
  record: { months: number; surveyMiss: number; modelMiss: number; surveyCloser: number; since: string; until: string; skipped: string[] } | null;
}

export function households(survey: Point[], model1: Point[], cpiIndex: Point[]): Households | null {
  const s = byMonth(survey);
  const m = byMonth(model1);
  const cpi = byMonth(cpiIndex);
  const both = [...s.keys()].filter((k) => m.has(k)).sort();
  if (!both.length) return null;
  const pairs: [string, number][] = both.map((k) => [`${k}-01`, s.get(k)! - m.get(k)!]);
  const last = both[both.length - 1];
  const sv = rounded(s.get(last)!, 1);
  const mv = rounded(m.get(last)!, 1);
  const yo = yearOver(cpi, last);
  const sMiss: number[] = [];
  const mMiss: number[] = [];
  const done: string[] = [];
  const skipped: string[] = [];
  let closer = 0;
  for (const k of both) {
    const ahead = cpi.get(shiftMonths(k, 12));
    const now = cpi.get(k);
    if (ahead == null || now == null) {
      skipped.push(k);
      continue;
    }
    const actual = (ahead / now - 1) * 100;
    const a = Math.abs(s.get(k)! - actual);
    const b = Math.abs(m.get(k)! - actual);
    sMiss.push(a);
    mMiss.push(b);
    if (a < b) closer++;
    done.push(k);
  }
  return {
    month: `${last}-01`,
    survey: sv,
    model: mv,
    gap: rounded(sv - mv, 1),
    history: standing(pairs, s.get(last)! - m.get(last)!),
    cpi: yo.value,
    cpiMissing: cpi.size ? yo.missing : null,
    cpiPending: cpi.size > 0 && yo.missing != null && monthOf(yo.missing) > [...cpi.keys()].sort().pop()!,
    record: done.length
      ? {
          months: done.length,
          surveyMiss: median(sMiss)!,
          modelMiss: median(mMiss)!,
          surveyCloser: closer,
          since: `${done[0]}-01`,
          until: `${done[done.length - 1]}-01`,
          skipped: skipped.filter((k) => k > done[0] && k < done[done.length - 1]).map((k) => `${k}-01`),
        }
      : null,
  };
}

export function householdWords(x: Households): string {
  const pc1 = (v: number) => `${signed(v, 1)}%`;
  let t = `In ${month(x.month)} households expected prices to change by ${pc1(x.survey)} over the next year; the Cleveland Fed’s model, ${pc1(x.model)}.`;
  t += x.gap === 0 ? ' The two agreed.' : ` Households were ${Math.abs(x.gap).toFixed(1)} points ${x.gap > 0 ? 'higher' : 'lower'}.`;
  t += standingWords(x.history, 1);
  t +=
    x.cpi != null
      ? rounded(x.cpi, 1) === 0
        ? ` Prices were unchanged over the year to ${month(x.month)} (CPI).`
        : ` Prices actually ${x.cpi > 0 ? 'rose' : 'fell'} ${signed(Math.abs(x.cpi), 1)}% over the year to ${month(x.month)} (CPI).`
      : x.cpiMissing
        ? x.cpiPending
          ? ` The CPI for ${month(x.cpiMissing)} isn’t out yet, so there is no actual 12-month change to set beside it.`
          : ` The CPI’s 12-month change to ${month(x.month)} can’t be worked out: FRED has no index for ${month(x.cpiMissing)} (it isn’t estimated).`
        : '';
  if (x.record) {
    const r = x.record;
    const share = sharePct(r.surveyCloser, r.months);
    const who = rounded(r.surveyMiss, 1) < rounded(r.modelMiss, 1) ? 'households missed by less' : rounded(r.surveyMiss, 1) > rounded(r.modelMiss, 1) ? 'the model missed by less' : 'both missed by about the same';
    t += ` Their record against what the CPI did over the following year, ${month(r.since)} to ${month(r.until)}: ${who} (median miss ${signed(r.surveyMiss, 1)} points for households, ${signed(r.modelMiss, 1)} for the model), and households were closer in ${share}% of ${r.months} month${r.months === 1 ? '' : 's'}.`;
    if (r.skipped.length) {
      const names = r.skipped.slice(0, 3).map(month).join(', ');
      t += ` Left out for a missing CPI reading: ${names}${r.skipped.length > 3 ? ` and ${r.skipped.length - 3} more` : ''}.`;
    }
  }
  return t;
}
