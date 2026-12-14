/**
 * Macro → Growth this quarter: two more household-credit blocks beside "Households behind on their cards". Pure and
 * tested (householdCredit.test.ts); drawn in householdCreditView.ts from FRED through macro.series raw with the full
 * history (helper 105; older helpers send 2006 onwards, which the words then say).
 *
 * Debt payments against income: the Federal Reserve's household debt service ratio (TDSP: required payments on
 * mortgage and consumer debt as a percent of disposable personal income, quarterly; FRED has it from 2005), split
 * into its mortgage (MDSP) and consumer (CDSP) parts, which the Fed publishes so that they add up to the total; the
 * split is shown only when they do as printed (2 decimals). Dynan, Johnson and Pence, "Recent Changes to a Measure
 * of U.S. Household Debt Service", Federal Reserve Bulletin 89 (2003). Figures are compared as printed (2 decimals).
 *
 * Banks' card lending: the Senior Loan Officer Survey's net share of banks tightening standards for credit card loans
 * (DRTSCLCC, quarterly since 1996), with the same +-10 tightening/easing words as the business-lending reading. Its
 * record against the card delinquency rate (DRCCLACBS) over the year before and the year after the quarter each spell
 * of tightening, steady or easing surveys began with (one entry per spell, since back-to-back surveys share almost the
 * same year of card readings), grouped by what banks did: a record, no fitted rule (Lown and Morgan, "The Credit Cycle and the Business Cycle", Journal of
 * Money, Credit and Banking 38, 2006, on the survey leading lending). Readings, not signals.
 */
import { rounded, signed } from './conditions';
import { monthLabel, sharePct, shiftMonths } from './expectations';
import { recessionStarts, type MonthPoint } from './sahm';
import { quarterLabel } from './slackCards';

export type Point = MonthPoint;

const monthOf = (iso: string) => iso.slice(0, 7);
/** Readings by month, rounded as printed. */
const byMonth = (xs: Point[], d: number) => new Map(xs.filter((p) => Number.isFinite(p.value)).map((p) => [monthOf(p.time), rounded(p.value, d)]));

export interface DebtService {
  quarter: string;
  /** percent of disposable income, as printed (2 decimals) */
  total: number;
  /** the published parts, only when they add up to the total as printed */
  mortgage: number | null;
  consumer: number | null;
  /** the parts were loaded but didn't add up as printed (so they are left out and the words say so) */
  partsDisagree: boolean;
  /** the parts were loaded but have no reading for this quarter */
  partsMissing: boolean;
  yearAgo: number | null;
  peak: { quarter: string; value: number };
  low: { quarter: string; value: number };
  /** the first recession that began within 6 months after the peak quarter started (null when none or not loaded) */
  peakBefore: string | null;
  quarters: number;
  higher: number;
  lower: number;
  since: string;
}

export function debtService(tdsp: Point[], mdsp: Point[], cdsp: Point[], usrec: Point[]): DebtService | null {
  const t = byMonth(tdsp, 2);
  const keys = [...t.keys()].sort();
  if (!keys.length) return null;
  const q = keys[keys.length - 1];
  const total = t.get(q)!;
  const m = byMonth(mdsp, 2).get(q);
  const c = byMonth(cdsp, 2).get(q);
  const both = m != null && c != null;
  const adds = both && rounded(m + c - total, 2) === 0;
  // the first quarter at the highest (lowest) reading, so a repeat later doesn't move the date
  const pick = (better: (a: number, b: number) => boolean) => keys.reduce((best, k) => (better(t.get(k)!, t.get(best)!) ? k : best), keys[0]);
  const hi = pick((a, b) => a > b);
  const lo = pick((a, b) => a < b);
  const peakBefore = recessionStarts(usrec).find((s) => monthOf(s) >= hi && monthOf(s) <= shiftMonths(hi, 6)) ?? null;
  return {
    quarter: `${q}-01`,
    total,
    mortgage: adds ? m : null,
    consumer: adds ? c : null,
    partsDisagree: both && !adds,
    partsMissing: mdsp.length > 0 && cdsp.length > 0 && !both,
    yearAgo: t.get(shiftMonths(q, -12)) ?? null,
    peak: { quarter: `${hi}-01`, value: t.get(hi)! },
    low: { quarter: `${lo}-01`, value: t.get(lo)! },
    peakBefore,
    quarters: keys.length,
    higher: keys.filter((k) => t.get(k)! > total).length,
    lower: keys.filter((k) => t.get(k)! < total).length,
    since: `${keys[0]}-01`,
  };
}

const pc2 = (v: number) => `${v.toFixed(2)}%`;
const pts2 = (v: number) => `${Math.abs(v).toFixed(2)} points`;

export function debtServiceWords(x: DebtService): string {
  let t = `In ${quarterLabel(x.quarter)} households’ required payments on their debts took ${pc2(x.total)} of their income after tax`;
  t += x.mortgage != null && x.consumer != null ? `: ${pc2(x.mortgage)} on mortgages and ${pc2(x.consumer)} on consumer debt such as cards, car and student loans.` : '.';
  if (x.yearAgo != null) {
    const d = rounded(x.total - x.yearAgo, 2);
    t += d === 0 ? ' The same as a year earlier.' : ` That is ${d > 0 ? 'up' : 'down'} ${pts2(d)} from ${pc2(x.yearAgo)} a year earlier.`;
  }
  const from = x.since.slice(0, 4);
  if (x.quarters > 1) {
    const below = rounded(x.peak.value - x.total, 2);
    t +=
      below === 0
        ? ` The highest of ${x.quarters} quarters since ${from}.`
        : ` The highest since ${from} was ${pc2(x.peak.value)} in ${quarterLabel(x.peak.quarter)}${x.peakBefore ? `, just before the recession that began in ${monthLabel(x.peakBefore)}` : ''}; today is ${pts2(below)} below it, and ${x.higher === 1 ? `only one quarter since ${from} was` : `${sharePct(x.higher, x.quarters)}% of quarters since ${from} were`} higher.`;
  }
  if (x.partsDisagree) t += ' The mortgage and consumer parts FRED sent don’t add up to the total, so they are left out.';
  else if (x.partsMissing) t += ` FRED has no mortgage and consumer split for ${quarterLabel(x.quarter)} yet.`;
  return t;
}

/** Net share of banks tightening at or beyond which the survey reads as tightening (or, negative, easing): the same
 * step as the business-lending reading (helper creditdesk.LENDING_STEP). */
export const LENDING_STEP = 10;
export type LendingRead = 'tightening' | 'easing' | 'steady';
export const lendingRead = (net: number): LendingRead => (net >= LENDING_STEP ? 'tightening' : net <= -LENDING_STEP ? 'easing' : 'steady');

export interface RecordRow {
  read: LendingRead;
  /** spells of this kind (runs of consecutive quarterly surveys with the same reading; a gap ends a spell) whose
   * surveyed quarter has a card rate */
  spells: number;
  /** spells with the card rate a year before / a year after, and how many of those saw it rise */
  beforeN: number;
  afterN: number;
  beforeUp: number;
  afterUp: number;
  /** median change of the card delinquency rate (points, as printed) over the year before / after the spell began */
  before: number | null;
  after: number | null;
}

export interface CardLending {
  quarter: string;
  net: number;
  previous: number | null;
  read: LendingRead;
  low: number;
  high: number;
  surveys: number;
  tighter: number;
  looser: number;
  since: string;
  /** rows tightening, steady, easing; empty when no card reading meets a survey */
  record: RecordRow[];
  recordSince: string | null;
  recordUntil: string | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** The quarter a survey asks about: banks answer for the three months before the survey month, so the October
 * survey (FRED date 2026-10-01) describes July to September (FRED's card rate dated 2026-07-01). */
export const surveyedQuarter = (survey: string) => shiftMonths(survey, -3);

export function cardLending(net: Point[], card: Point[]): CardLending | null {
  const n = byMonth(net, 1);
  const keys = [...n.keys()].sort();
  if (!keys.length) return null;
  const q = keys[keys.length - 1];
  const v = n.get(q)!;
  const c = byMonth(card, 2);
  // one entry per spell, measured from its first survey: back-to-back surveys share almost the same year of card
  // readings, so counting each one would count one episode many times
  const groups = new Map<LendingRead, { spells: number; before: number[]; after: number[] }>((['tightening', 'steady', 'easing'] as const).map((r) => [r, { spells: 0, before: [], after: [] }]));
  const used: string[] = [];
  keys.forEach((k, i) => {
    const read = lendingRead(n.get(k)!);
    const starts = i === 0 || lendingRead(n.get(keys[i - 1])!) !== read || shiftMonths(keys[i - 1], 3) !== k;
    const at = surveyedQuarter(k);
    const now = c.get(at);
    if (!starts || now == null) return;
    const g = groups.get(read)!;
    g.spells++;
    const ago = c.get(shiftMonths(at, -12));
    const next = c.get(shiftMonths(at, 12));
    if (ago != null) g.before.push(rounded(now - ago, 2));
    if (next != null) g.after.push(rounded(next - now, 2));
    used.push(k);
  });
  const record: RecordRow[] = used.length
    ? [...groups].map(([read, g]) => ({
        read,
        spells: g.spells,
        beforeN: g.before.length,
        afterN: g.after.length,
        beforeUp: g.before.filter((d) => d > 0).length,
        afterUp: g.after.filter((d) => d > 0).length,
        before: median(g.before),
        after: median(g.after),
      }))
    : [];
  const vals = keys.map((k) => n.get(k)!);
  const prev = keys.length > 1 ? keys[keys.length - 2] : null;
  return {
    quarter: `${q}-01`,
    net: v,
    // only the survey just before (quarterly), never an older one across a gap
    previous: prev && shiftMonths(prev, 3) === q ? n.get(prev)! : null,
    read: lendingRead(v),
    low: Math.min(...vals),
    high: Math.max(...vals),
    surveys: keys.length,
    tighter: vals.filter((x) => x > v).length,
    looser: vals.filter((x) => x < v).length,
    since: `${keys[0]}-01`,
    record,
    recordSince: used.length ? `${used[0]}-01` : null,
    recordUntil: used.length ? `${used[used.length - 1]}-01` : null,
  };
}

const net1 = (v: number) => `${v > 0 ? '+' : ''}${signed(v, 1)}`;
/** A median change in points, said as a rise or fall (never "+0.00"). */
export const moveWords = (v: number) => {
  const r = rounded(v, 2);
  return r === 0 ? 'no change' : `${r > 0 ? 'up' : 'down'} ${Math.abs(r).toFixed(2)} points`;
};

export function cardLendingWords(x: CardLending, cardLoaded: boolean): string {
  const v = rounded(x.net, 1);
  const what = v > 0 ? `a net ${v.toFixed(1)}% of banks tightened` : v < 0 ? `a net ${Math.abs(v).toFixed(1)}% of banks eased` : 'as many banks eased as tightened';
  let t = `In the ${monthLabel(x.quarter)} survey ${what} their standards for credit card loans`;
  t += x.previous != null ? ` (previous survey: ${net1(x.previous)}%).` : '.';
  t +=
    x.read === 'tightening'
      ? ` That is broad tightening (${LENDING_STEP} or more): cards are getting harder to get.`
      : x.read === 'easing'
        ? ` That is broad easing (${LENDING_STEP} or more): cards are getting easier to get.`
        : ` Within ${LENDING_STEP} points of zero: about steady.`;
  const from = x.since.slice(0, 4);
  if (x.surveys > 1) t += x.tighter === 0 ? ` No survey since ${from} was tighter.` : ` ${sharePct(x.tighter, x.surveys)}% of surveys since ${from} were tighter.`;
  if (!cardLoaded) return `${t} The record against late card payments needs the card delinquency rate (FRED DRCCLACBS), which couldn’t be loaded right now.`;
  if (!x.record.length) return `${t} There is no record against late card payments: the card delinquency rate FRED sent doesn’t reach back to any survey.`;
  const tight = x.record.find((r) => r.read === 'tightening');
  if (tight && tight.spells) {
    t += ` Banks began a spell of broad tightening ${tight.spells === 1 ? 'once' : `${tight.spells} times`} since ${x.recordSince!.slice(0, 4)}.`;
    if (tight.beforeN && tight.before != null) t += ` Late card payments had risen over the year before ${tight.beforeUp} of ${tight.beforeN} (median ${moveWords(tight.before)})`;
    if (tight.afterN && tight.after != null) t += `${tight.beforeN ? ' and' : ' Late card payments'} rose over the year after ${tight.afterUp} of ${tight.afterN} (median ${moveWords(tight.after)})`;
    if (tight.beforeN || tight.afterN) t += '.';
    const mixed = tight.afterUp > 0 && tight.afterUp < tight.afterN;
    t += mixed ? ' Too few spells, and they point both ways, to read the survey as a warning: it is a record, not a signal.' : ` With ${tight.spells === 1 ? 'one spell' : `${tight.spells} spells`} it is a record, not a warning signal.`;
  }
  return t;
}
