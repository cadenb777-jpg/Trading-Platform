/**
 * Macro → two more blocks. Pure and tested (slackCards.test.ts); drawn in slackCardsView.ts from FRED through
 * macro.series raw with the full history (helper 105; older helpers send 2006 onwards, which the words then say).
 *
 * Slack (Jobs market): the unemployment rate (UNRATE, monthly) minus the Congressional Budget Office's noncyclical rate
 * of unemployment (NROU, quarterly), each month against its own quarter's estimate. Below zero, fewer people are out of
 * work than the rate that keeps inflation steady: a tight labour market. CBO publishes NROU for quarters ahead as its
 * own projection, so the newest quarters are a projection, said so. The natural rate itself is uncertain by more than a
 * point either way (Staiger, Stock and Watson, "The NAIRU, Unemployment and Monetary Policy", Journal of Economic
 * Perspectives 11, 1997), which the words say rather than draw a band that isn't published. Months are looked up by
 * date: BLS published no October 2025 jobs report, so a comparison needing it is left out and named.
 *
 * Households behind on their cards (Growth this quarter): the delinquency rate on credit card loans at all commercial
 * banks (DRCCLACBS, quarterly since 1991) and on all consumer loans (DRCLACBS, since 1987), from the Federal Reserve's
 * charge-off and delinquency release. Shown with the change over a year, its place among every quarter since 1991, and
 * what the card rate did over the year before each recession since (NBER dates, USREC). With three recessions since
 * 1991 no warning line is fitted: the record is shown as it is (Mian and Sufi, "Household Leverage and the Recession of
 * 2007-09", IMF Economic Review 58, 2010, on household debt leading spending). Readings, not signals.
 */
import { rounded, signed } from './conditions';
import { monthLabel as month, sharePct, shiftMonths } from './expectations';
import { recessionStarts, type MonthPoint } from './sahm';

export type Point = MonthPoint;

const monthOf = (iso: string) => iso.slice(0, 7);
const byMonth = (xs: Point[]) => new Map(xs.filter((p) => Number.isFinite(p.value)).map((p) => [monthOf(p.time), p.value]));

/** The quarter a month falls in, as its first month ('2026-11' -> '2026-10'). */
export function quarterOf(m: string): string {
  const [y, mm] = m.slice(0, 7).split('-').map(Number);
  return `${y}-${String(Math.floor((mm - 1) / 3) * 3 + 1).padStart(2, '0')}`;
}

/** 'Q3 2026' for '2026-07-01'. */
export const quarterLabel = (iso: string) => `Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1} ${iso.slice(0, 4)}`;

export interface Slack {
  month: string;
  /** both as printed, 1 decimal (BLS publishes the rate to 1 decimal), and the gap from them */
  rate: number;
  natural: number;
  gap: number;
  /** the gap a year earlier (null + what is missing: the month's rate or its quarter's estimate) */
  yearAgo: number | null;
  yearAgoMissing: { series: 'rate' | 'natural'; date: string } | null;
  /** the month's quarter isn't over yet on `today`, so CBO's estimate for it is a projection */
  projected: boolean;
  /** the lowest and highest gap as printed (for the range track) */
  low: number;
  high: number;
  /** months compared, and how many had a lower gap (tighter) or a higher one (looser); ties are neither */
  months: number;
  tighter: number;
  looser: number;
  since: string;
}

/** The newest month with an unemployment rate and its quarter's natural-rate estimate, and its place in history. */
export function slack(unrate: Point[], nrou: Point[], today: string = new Date().toISOString()): Slack | null {
  const u = byMonth(unrate);
  const n = byMonth(nrou);
  // every gap as printed (both to 1 decimal), so the ranking, the range and the headline agree
  const printed = (m: string) => rounded(rounded(u.get(m)!, 1) - rounded(n.get(quarterOf(m))!, 1), 1);
  const pairs = [...u.keys()]
    .filter((m) => n.has(quarterOf(m)))
    .sort()
    .map((m) => [m, printed(m)] as const);
  if (!pairs.length) return null;
  const [m] = pairs[pairs.length - 1];
  const rate = rounded(u.get(m)!, 1);
  const natural = rounded(n.get(quarterOf(m))!, 1);
  const gap = printed(m);
  const before = shiftMonths(m, -12);
  const ua = u.get(before);
  const na = n.get(quarterOf(before));
  const gaps = pairs.map(([, g]) => g);
  return {
    month: `${m}-01`,
    rate,
    natural,
    gap,
    yearAgo: ua != null && na != null ? printed(before) : null,
    yearAgoMissing: ua == null ? { series: 'rate', date: `${before}-01` } : na == null ? { series: 'natural', date: `${quarterOf(before)}-01` } : null,
    projected: quarterOf(m) >= quarterOf(today),
    low: Math.min(...gaps),
    high: Math.max(...gaps),
    months: pairs.length,
    tighter: gaps.filter((g) => g < gap).length,
    looser: gaps.filter((g) => g > gap).length,
    since: `${pairs[0][0]}-01`,
  };
}

const pc1 = (v: number) => `${signed(v, 1)}%`;

export function slackWords(x: Slack): string {
  const g = Math.abs(x.gap).toFixed(1);
  let t = `In ${month(x.month)} unemployment was ${pc1(x.rate)}, against the Congressional Budget Office’s estimate of ${pc1(x.natural)} for the rate that keeps inflation steady${x.projected ? ' (a projection: this quarter isn’t over)' : ''}.`;
  t +=
    x.gap === 0
      ? ' The two matched: no slack and no squeeze.'
      : x.gap < 0
        ? ` That is ${g} points below it: fewer people out of work than that rate, a tight labour market that can push pay and prices up.`
        : ` That is ${g} points above it: more people out of work than that rate, slack that holds pay and prices down.`;
  if (x.yearAgo != null) {
    const d = rounded(x.gap - x.yearAgo, 1);
    t += d === 0 ? ' The same gap as a year earlier.' : ` A year earlier the gap was ${signed(x.yearAgo, 1)} points, so the market has ${d < 0 ? 'tightened' : 'loosened'} since.`;
  } else if (x.yearAgoMissing)
    t +=
      x.yearAgoMissing.series === 'rate'
        ? ` There is no comparison with a year earlier: FRED has no unemployment rate for ${month(x.yearAgoMissing.date)} (it isn’t estimated).`
        : ` There is no comparison with a year earlier: FRED has no CBO estimate for ${quarterLabel(x.yearAgoMissing.date)}.`;
  const from = x.since.slice(0, 4);
  if (x.months > 1) t += x.tighter === 0 ? ` No month since ${from} was tighter.` : ` ${sharePct(x.tighter, x.months)}% of months since ${from} were tighter.`;
  t += ' The natural rate is itself an estimate, uncertain by more than a point either way.';
  return t;
}

export interface CardRates {
  quarter: string;
  card: number;
  /** the card rate a year (4 quarters) earlier, null when missing */
  cardYearAgo: number | null;
  /** all consumer loans, the same quarter (null when FRED has none for it) */
  consumer: number | null;
  /** quarters of card history, how many had a lower / higher rate (ties are neither), the first quarter */
  quarters: number;
  lower: number;
  higher: number;
  since: string;
  /** the card rate's change over the year to the last quarter before each recession that starts inside its history */
  before: { start: string; quarter: string; change: number }[];
}

export function cardRates(card: Point[], consumer: Point[], usrec: Point[]): CardRates | null {
  const c = byMonth(card);
  const keys = [...c.keys()].sort();
  if (!keys.length) return null;
  const q = keys[keys.length - 1];
  const v = c.get(q)!;
  const before: CardRates['before'] = [];
  for (const s of recessionStarts(usrec)) {
    const sm = monthOf(s);
    // the newest quarter that ended before the recession's first month, with a reading a year before it
    const last = keys.filter((k) => shiftMonths(k, 2) < sm).pop();
    // only the quarter just before (a gap in the data never stands in an older quarter)
    if (!last || shiftMonths(last, 5) < sm) continue;
    const ago = c.get(shiftMonths(last, -12));
    if (ago == null) continue;
    before.push({ start: s, quarter: `${last}-01`, change: c.get(last)! - ago });
  }
  return {
    quarter: `${q}-01`,
    card: v,
    cardYearAgo: c.get(shiftMonths(q, -12)) ?? null,
    consumer: byMonth(consumer).get(q) ?? null,
    quarters: keys.length,
    lower: keys.filter((k) => c.get(k)! < v).length,
    higher: keys.filter((k) => c.get(k)! > v).length,
    since: `${keys[0]}-01`,
    before,
  };
}

const pts = (v: number) => `${Math.abs(v).toFixed(2)} points`;

export function cardWords(x: CardRates, usrecLoaded: boolean): string {
  let t = `In ${quarterLabel(x.quarter)}, ${x.card.toFixed(2)}% of credit card balances at US banks were 30 days or more past due`;
  t += x.consumer != null ? ` (${x.consumer.toFixed(2)}% of all consumer loans).` : '.';
  if (x.cardYearAgo != null) {
    const d = rounded(x.card - x.cardYearAgo, 2);
    t += d === 0 ? ' The same as a year earlier.' : ` That is ${d > 0 ? 'up' : 'down'} ${pts(d)} from ${x.cardYearAgo.toFixed(2)}% a year earlier.`;
  }
  const from = x.since.slice(0, 4);
  if (x.quarters > 1) t += x.higher === 0 ? ` The highest of ${x.quarters} quarters since ${from}.` : x.lower === 0 ? ` The lowest of ${x.quarters} quarters since ${from}.` : ` Higher than in ${sharePct(x.lower, x.quarters)}% of quarters since ${from}.`;
  if (!usrecLoaded) return `${t} The record before recessions needs the NBER recession dates (FRED USREC), which couldn’t be loaded right now.`;
  if (x.before.length) {
    const parts = x.before.map((b) => {
      const c = rounded(b.change, 2);
      return `${c === 0 ? 'unchanged' : `${c > 0 ? 'up' : 'down'} ${Math.abs(c).toFixed(2)}`} before the one starting ${month(b.start)}`;
    });
    t += ` Over the year before each recession since ${from}, the card rate was ${parts.join(', ')}: too few recessions to fit a warning line, so none is drawn.`;
  }
  return t;
}
