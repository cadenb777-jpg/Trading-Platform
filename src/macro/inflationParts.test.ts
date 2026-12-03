import { describe, expect, it } from 'vitest';
import { householdWords, households, lastOfMonth, makeup, makeupWords, nearMonthEnd, stackParts, yearOver, type Point } from './inflationParts';

const p = (time: string, value: number): Point => ({ time, value });

// FRED, downloaded 2026-12-03: the Cleveland Fed's October and November 2026 estimates, and the daily 10-year
// Treasury (DGS10) and TIPS (DFII10) yields at the end of September and October 2026
const REAL10 = [p('2026-10-01', 2.47848505), p('2026-11-01', 2.26492636)];
const EXP10 = [p('2026-10-01', 2.73553113), p('2026-11-01', 2.66630958)];
const DGS10 = [p('2026-09-29', 5.26), p('2026-09-30', 5.29), p('2026-10-29', 4.98), p('2026-10-30', 4.94), p('2026-11-02', 5.01)];
const DFII10 = [p('2026-09-30', 2.93), p('2026-10-29', 2.63), p('2026-10-30', 2.6), p('2026-11-02', 2.65)];
const REAL1 = [p('2026-10-01', 1.48806663), p('2026-11-01', 1.11048678)];

describe('What the 10-year yield is made of', () => {
  it('takes the last reading of each month, only when it is near the month’s end', () => {
    const m = lastOfMonth([p('2026-10-30', 4.94), p('2026-10-29', 4.98), p('2026-11-02', 5.01), p('2026-10-31', NaN)]);
    expect(m.get('2026-10')).toEqual(p('2026-10-30', 4.94));
    // a series that stops on Nov 2 (a stale saved copy) has no November month-end
    expect(m.has('2026-11')).toBe(false);
    // Oct 30 2026 was a Friday (31st a Saturday); Dec 31 2027 a Friday; Feb 25 2027 is 4 days from the end (28 days)
    expect([nearMonthEnd('2026-10-30'), nearMonthEnd('2027-12-31'), nearMonthEnd('2027-02-25'), nearMonthEnd('2027-02-22'), nearMonthEnd('2026-11-18')]).toEqual([true, true, true, false, false]);
  });

  it('splits the yield on the day before the estimate, parts adding up as printed', () => {
    const x = makeup(REAL10, EXP10, DGS10, DFII10, REAL1)!;
    expect([x.month, x.day, x.nominal, x.real, x.expected, x.rest]).toEqual(['2026-11-01', '2026-10-30', 4.94, 2.26, 2.67, 0.01]);
    expect(x.real + x.expected + x.rest).toBeCloseTo(x.nominal, 10);
    // the rest: October 5.29 - 2.47848505 - 2.73553113 = 0.07598382; November 4.94 - 2.26492636 - 2.66630958 = 0.00876406
    expect(x.history).toMatchObject({ months: 2, lower: 0, higher: 1, since: '2026-10-01' });
    expect(x.history.typical).toBeCloseTo((0.07598382 + 0.00876406) / 2, 8);
    // TIPS: 2.60 - 2.26 as printed; history 2.93 - 2.47848505 = 0.45151495 and 2.60 - 2.26492636 = 0.33507364
    expect(x.tips).toMatchObject({ value: 2.6, gap: 0.34, history: { months: 2, lower: 0, higher: 1 } });
    expect(x.real1).toBe(1.11048678);
    expect(makeupWords(x)).toBe(
      'For November 2026 the Cleveland Fed’s model splits the 10-year Treasury yield of 4.94% (Oct 30, 2026, the last trading day before the estimate) into an expected real rate of 2.26% and expected inflation of 2.67%. That leaves 0.01 points for the inflation risk premium and what the model doesn’t fit. The lowest of 2 months since 2026 (median 0.04). The 10-year TIPS yield that day, 2.60%, was 0.34 points above the model’s real rate, mostly the extra yield TIPS pay for being harder to trade. Over the next year alone, the model expects a real rate of 1.11%.',
    );
  });

  it('never borrows an older day when a month of yields is missing, and says a negative rest plainly', () => {
    // no October yields: November can't be compared, so October (against Sep 30) is the newest
    const x = makeup(REAL10, EXP10, DGS10.filter((q) => !q.time.startsWith('2026-10')), [], [])!;
    expect([x.month, x.day, x.rest]).toEqual(['2026-10-01', '2026-09-30', 0.07]);
    expect(x.tips).toBeNull();
    expect(x.real1).toBeNull();
    const neg = makeup(REAL10, EXP10, [p('2026-10-30', 4.71)], [], [])!;
    expect(neg.rest).toBe(-0.22);
    expect(makeupWords(neg)).toMatch(/The two parts come to more than the yield by 0\.22 points: the inflation risk premium is negative or the model doesn’t fit this month\./);
    expect(makeup([], EXP10, DGS10, DFII10, REAL1)).toBeNull();
  });

  it('lays the parts end to end, a negative part running back', () => {
    const s = stackParts([
      { label: 'real', value: 2.26 },
      { label: 'expected', value: 2.67 },
      { label: 'rest', value: -0.22 },
    ]);
    expect(s.segs.map((x) => [x.from, x.to].map((v) => Number(v.toFixed(2))))).toEqual([
      [0, 2.26],
      [2.26, 4.93],
      [4.93, 4.71],
    ]);
    expect([s.lo, Number(s.hi.toFixed(2))]).toEqual([0, 4.93]);
    // August 2020: the model's real rate was negative (-0.41)
    expect(stackParts([{ label: 'real', value: -0.41 }, { label: 'expected', value: 1.5 }]).lo).toBe(-0.41);
  });
});

describe('Households against markets', () => {
  // FRED MICH (University of Michigan), EXPINF1YR and CPIAUCSL, downloaded 2026-12-03 (FRED has no October 2025 CPI)
  const MICH = [p('1982-01-01', 5.1), p('1982-02-01', 5.2), p('1982-03-01', 4.2), p('2026-10-01', 4.7)];
  const EXP1 = [p('1982-01-01', 6.3945071), p('1982-02-01', 6.4321077), p('1982-03-01', 6.3877317), p('2026-10-01', 2.98009996)];
  const CPI = [p('1982-01-01', 94.4), p('1982-02-01', 94.7), p('1982-03-01', 94.7), p('1983-01-01', 97.9), p('1983-02-01', 98.0), p('1983-03-01', 98.1), p('2025-09-01', 324.245), p('2026-09-01', 336.298), p('2026-10-01', 337.476)];

  it('looks up 12-month CPI changes by date and names a missing month', () => {
    const levels = new Map(CPI.map((q) => [q.time.slice(0, 7), q.value]));
    expect(yearOver(levels, '1983-01').value).toBeCloseTo((97.9 / 94.4 - 1) * 100, 10);
    expect(yearOver(levels, '2026-10')).toEqual({ value: null, missing: '2025-10-01' });
    expect(yearOver(levels, '2026-11')).toEqual({ value: null, missing: '2026-11-01' });
  });

  it('sets the survey against the model and scores both on what the CPI did next', () => {
    const x = households(MICH, EXP1, CPI)!;
    expect([x.month, x.survey, x.model, x.gap, x.cpi, x.cpiMissing]).toEqual(['2026-10-01', 4.7, 3, 1.7, null, '2025-10-01']);
    // gaps: -1.2945071, -1.2321077, -2.1877317, 1.71990004 -> the highest; median (-1.2945071 - 1.2321077) / 2
    expect(x.history).toMatchObject({ months: 4, lower: 3, higher: 0, since: '1982-01-01' });
    expect(x.history.typical).toBeCloseTo(-1.2633074, 7);
    // next 12 months: Jan 1982 97.9 / 94.4 = 3.7076%, Feb 98.0 / 94.7 = 3.4847%, Mar 98.1 / 94.7 = 3.5903%
    // misses: households 1.3924, 1.7153, 0.6097; model 2.6869, 2.9474, 2.7974 -> medians 1.3924 and 2.7974
    expect(x.record).toMatchObject({ months: 3, surveyCloser: 3, since: '1982-01-01', until: '1982-03-01' });
    expect(x.record!.surveyMiss).toBeCloseTo(5.1 - (97.9 / 94.4 - 1) * 100, 10);
    expect(x.record!.modelMiss).toBeCloseTo(6.3877317 - (98.1 / 94.7 - 1) * 100, 10);
    expect(x.record!.skipped).toEqual([]);
    expect(householdWords(x)).toBe(
      'In October 2026 households expected prices to change by 4.7% over the next year; the Cleveland Fed’s model, 3.0%. Households were 1.7 points higher. The highest of 4 months since 1982 (median −1.3). The CPI’s 12-month change to October 2026 can’t be worked out: FRED has no index for October 2025 (it isn’t estimated). Their record against what the CPI did over the following year, January 1982 to March 1982: households missed by less (median miss 1.4 points for households, 2.8 for the model), and households were closer in 100% of 3 months.',
    );
  });

  it('reads September 2026 with its CPI, and a record where the model wins', () => {
    const x = households([p('2026-09-01', 4.6)], [p('2026-09-01', 2.65987663)], CPI)!;
    expect(x.cpi).toBeCloseTo((336.298 / 324.245 - 1) * 100, 10);
    expect(householdWords(x)).toMatch(/Households were 1\.9 points higher\. Prices actually rose 3\.7% over the year to September 2026 \(CPI\)\.$/);
    const y = households([p('1982-01-01', 9)], [p('1982-01-01', 4)], CPI)!;
    expect(householdWords(y)).toMatch(/the model missed by less \(median miss 5\.3 points for households, 0\.3 for the model\), and households were closer in 0% of 1 month\.$/);
    expect(households([], EXP1, CPI)).toBeNull();
  });

  it('says a CPI fall as a fall, a month not yet published as such, and names months the record left out', () => {
    // 2009: the CPI fell over the year to July (FRED CPIAUCSL 219.016 in Jul 2008, 214.726 in Jul 2009; MICH 2.9, EXPINF1YR
    // 1.5522347 that month): 214.726 / 219.016 - 1 = -1.96%
    const fell = households([p('2009-07-01', 2.9)], [p('2009-07-01', 1.5522347)], [p('2008-07-01', 219.016), p('2009-07-01', 214.726)])!;
    expect(fell.cpi).toBeCloseTo((214.726 / 219.016 - 1) * 100, 10);
    expect(householdWords(fell)).toMatch(/the Cleveland Fed’s model, 1\.6%\. Households were 1\.3 points higher\. Prices actually fell 2\.0% over the year to July 2009 \(CPI\)\.$/);
    // the CPI stops at October 2026, the survey and model reach November 2026: not out yet, not "never published"
    const pending = households([p('2026-11-01', 4.5)], [p('2026-11-01', 3.1)], CPI)!;
    expect([pending.cpiMissing, pending.cpiPending]).toEqual(['2026-11-01', true]);
    expect(householdWords(pending)).toMatch(/The CPI for November 2026 isn’t out yet, so there is no actual 12-month change to set beside it\.$/);
    // a record across a missing CPI month: Feb 1982's year-ahead CPI (Feb 1983) is missing, so it is left out and named
    const gap = households(MICH.slice(0, 3), EXP1.slice(0, 3), CPI.filter((q) => q.time !== '1983-02-01'))!;
    expect(gap.record).toMatchObject({ months: 2, skipped: ['1982-02-01'] });
    expect(householdWords(gap)).toMatch(/Left out for a missing CPI reading: February 1982\.$/);
    // a gap below the model, and a history where every month is the same
    const below = households([p('2026-01-01', 2.5), p('2026-02-01', 2.5)], [p('2026-01-01', 3), p('2026-02-01', 3)], [])!;
    expect([below.gap, below.cpiMissing]).toEqual([-0.5, null]);
    expect(householdWords(below)).toBe('In February 2026 households expected prices to change by 2.5% over the next year; the Cleveland Fed’s model, 3.0%. Households were 0.5 points lower. The same as in the other month since 2026.');
  });
});
