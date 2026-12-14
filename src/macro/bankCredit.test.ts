import { describe, expect, it } from 'vitest';
import { creLoans, creWords, loanGrowth, loanGrowthWords, readingBefore, type Point } from './bankCredit';

const p = (time: string, value: number): Point => ({ time, value });

// FRED TOTLL (billions of dollars, weekly, Wednesdays), CPIAUCSL and DRCRELEXFACBS / COMREPUSQ159N, downloaded 2026-12-14
const TOTLL = [p('2006-12-27', 5878.9199), p('2007-12-26', 6486.2877), p('2008-12-24', 6931.0329), p('2025-12-03', 13270.3121), p('2026-09-02', 14048.0926), p('2026-12-02', 14311.7429)];
const CPI = [p('2025-10-01', NaN), p('2025-11-01', 325.063), p('2026-10-01', 337.476), p('2026-11-01', 337.196)];
// the 2008 recession's first month is January 2008 (FRED USREC)
const USREC = [p('2007-12-01', 0), p('2008-01-01', 1)];

describe('Bank lending, week by week', () => {
  it('finds the reading a year or 13 weeks earlier, within 3 days, never across a gap', () => {
    const byDay = new Map([['2025-12-03', 1], ['2026-09-02', 2]]);
    expect(readingBefore(byDay, '2026-12-02', 364)).toEqual({ time: '2025-12-03', value: 1 });
    expect(readingBefore(byDay, '2026-12-02', 91)).toEqual({ time: '2026-09-02', value: 2 });
    // 4 days off is too far
    expect(readingBefore(byDay, '2026-12-06', 91)).toBeNull();
  });

  it('works out growth, pace and real growth as printed, and its place among the weeks loaded', () => {
    const x = loanGrowth(TOTLL, CPI, USREC)!;
    // 14311.7429 / 13270.3121 - 1 = 7.848%; (14311.7429 / 14048.0926)^4 - 1 = 7.721%; CPI 337.196 / 325.063 - 1 = 3.733%
    expect(x.year).toBeCloseTo((14311.7429 / 13270.3121 - 1) * 100, 10);
    expect(x.pace).toBeCloseTo(((14311.7429 / 14048.0926) ** 4 - 1) * 100, 10);
    expect([x.week, x.yearFrom, x.cpiMonth, x.cpiMissing, x.real]).toEqual(['2026-12-02', '2025-12-03', '2026-11-01', null, 4.1]);
    // weeks with a year-earlier reading: 2007-12-26 (10.3), 2008-12-24 (6.9), 2026-12-02 (7.8)
    expect(x).toMatchObject({ weeks: 3, slower: 1, faster: 1, since: '2007-12-26', low: 6.9, high: 10.3 });
    // the week before January 2008: 6486.2877 / 5878.9199 - 1 = 10.33%; a year later 6931.0329 / 6486.2877 - 1 = 6.86%
    expect(x.record.map((r) => [r.start, Number(r.before.toFixed(2)), Number(r.after!.toFixed(2))])).toEqual([['2008-01-01', 10.33, 6.86]]);
    expect(loanGrowthWords(x, true)).toBe(
      'In the week to Dec 2, 2026 US banks held $14.31 trillion of loans and leases, up 7.8% on a year earlier (over the last 13 weeks, a pace of 7.7% a year). After prices (the CPI rose 3.7% over the year to November 2026), that is 4.1% real growth. Faster than in 33% of weeks since 2007 (median 7.8%). In the week before the recession that began in January 2008, loans had grown 10.3% over the year; a year later, 6.9%.',
    );
  });

  it('names a missing CPI month and an unloaded recession list, and says a lasting slowdown only when every case shows it', () => {
    // the newest CPI month at or before the loan week is October 2026, and FRED has no October 2025
    const x = loanGrowth(TOTLL, CPI.filter((q) => q.time !== '2026-11-01'), [])!;
    expect([x.real, x.cpiMissing, x.record]).toEqual([null, '2025-10-01', []]);
    expect(loanGrowthWords(x, false)).toMatch(/There is no real growth figure: FRED has no CPI for October 2025 \(it isn’t estimated\)\. .* The record around recessions needs the NBER recession dates \(FRED USREC\), which couldn’t be loaded right now\.$/);
    // two recessions, both slower a year later, both starting above the median week: the conclusion is said
    const weeks = [p('1999-12-29', 100), p('2000-12-27', 110), p('2001-12-26', 111), p('2003-12-31', 100), p('2004-12-29', 111), p('2005-12-28', 112)];
    const rec = [p('2000-12-01', 0), p('2001-01-01', 1), p('2004-12-01', 0), p('2005-01-01', 1)];
    const y = loanGrowth(weeks, [], rec)!;
    // the week before 2001-01-01: 2000-12-27, 110 / 100 = +10.0%, a year later 111 / 110 = +0.9%;
    // the week before 2005-01-01: 2004-12-29, 111 / 100 = +11.0%, a year later 112 / 111 = +0.9%; median week (0.9 + 10.0) / 2
    expect(y.record.map((r) => [r.start, Number(r.before.toFixed(1)), Number(r.after!.toFixed(1))])).toEqual([
      ['2001-01-01', 10, 0.9],
      ['2005-01-01', 11, 0.9],
    ]);
    expect(loanGrowthWords(y, true)).toMatch(/In the week before each of the 2 recessions since 2001 began, loans had grown 10\.0% to 11\.0% over the year \(median 10\.5%\), and growth was lower a year later in 2 of 2: bank lending has slowed after recessions began, not before them\.$/);
    // one recession that began with growth below the median week: only "once recessions began", never "not before"
    const low = [p('1999-12-29', 100), p('2000-12-27', 101), p('2001-12-26', 101.505), p('2003-12-31', 100), p('2004-12-29', 111), p('2005-12-28', 112), p('2009-12-30', 100), p('2010-12-29', 110), p('2011-12-28', 121)];
    // yearly: 1.0, 0.5, 11.0, 0.9, 10.0, 10.0 -> median (1.0 + 10.0) / 2 = 5.5; 1.0 before the first recession is below it
    expect(loanGrowthWords(loanGrowth(low, [], rec)!, true)).toMatch(/and growth was lower a year later in 2 of 2: bank lending has slowed once recessions began\.$/);
    expect(loanGrowth([], CPI, USREC)).toBeNull();
  });

  it('says a fall in prices as a fall, an unchanged figure as unchanged, and the slowest week as such', () => {
    // FRED CPIAUCSL: 219.016 in July 2008, 214.726 in July 2009 (-1.96%); loans -2.0% over the same year
    const x = loanGrowth([p('2008-07-02', 100), p('2009-07-01', 98)], [p('2008-07-01', 219.016), p('2009-07-01', 214.726)], [])!;
    expect(loanGrowthWords(x, true)).toBe('In the week to Jul 1, 2009 US banks held $0.10 trillion of loans and leases, down 2.0% on a year earlier. After prices (the CPI fell 2.0% over the year to July 2009), that is no real growth.');
    expect(loanGrowthWords(loanGrowth([p('2008-07-02', 100), p('2009-07-01', 100.01)], [], [])!, true)).toMatch(/, unchanged on a year earlier\./);
    // 2001-01-03: +10.0%; 2002-01-02: 111 / 110 = +0.9%, the slower of the two
    expect(loanGrowthWords(loanGrowth([p('2000-01-05', 100), p('2001-01-03', 110), p('2002-01-02', 111)], [], [])!, true)).toMatch(/The slowest of 2 weeks since 2001 \(median 5\.5%\)\./);
  });
});

describe('Commercial property loans behind', () => {
  const CRE = [p('1991-01-01', 11.99), p('2010-01-01', 8.75), p('2025-07-01', 1.57), p('2026-07-01', 1.48)];
  it('reads the newest quarter, its year change and place, with property prices beside it', () => {
    const x = creLoans(CRE, [p('2026-01-01', 7.5492240848), p('2026-04-01', 8.8068348464)])!;
    expect(x).toMatchObject({ quarter: '2026-07-01', rate: 1.48, yearAgo: 1.57, quarters: 4, higher: 3, peak: { quarter: '1991-01-01', value: 11.99 } });
    expect(creWords(x, true)).toBe(
      'In Q3 2026, 1.48% of commercial real estate loans at US banks (offices, shops, flats and other property, not farmland) were 30 days or more past due or no longer earning interest, down 0.09 points from 1.57% a year earlier. 75% of quarters since 1991 were higher; the highest was 11.99% in Q1 1991, when the series begins. Commercial property prices were up 8.8% over the year to Q2 2026.',
    );
  });

  it('says missing prices and a missing year-ago quarter plainly', () => {
    const x = creLoans(CRE.filter((q) => q.time !== '2025-07-01'), [])!;
    expect(x.yearAgo).toBeNull();
    expect(creWords(x, false)).toMatch(/were 30 days or more past due or no longer earning interest\. .* Commercial property prices \(FRED COMREPUSQ159N\) couldn’t be loaded right now\.$/);
    expect(creWords(x, true)).toMatch(/ FRED sent no commercial property price readings right now\.$/);
    // at the top of its history, and a peak that isn't the first quarter
    expect(creWords(creLoans([p('2024-01-01', 1), p('2025-01-01', 3), p('2026-01-01', 3)], [])!, true)).toMatch(/The highest of 3 quarters since 2024\./);
    expect(creWords(creLoans([p('2024-01-01', 1), p('2025-01-01', 3), p('2026-01-01', 2)], [])!, true)).toMatch(/33% of quarters since 2024 were higher; the highest was 3\.00% in Q1 2025\./);
    expect(creWords(creLoans(CRE, [p('2026-04-01', 0.04)])!, true)).toMatch(/Commercial property prices were unchanged over the year to Q2 2026\.$/);
    expect(creLoans([], [])).toBeNull();
  });
});
