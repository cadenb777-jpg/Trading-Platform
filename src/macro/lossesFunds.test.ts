import { describe, expect, it } from 'vitest';
import { CORCCACBS, DRCCLACBS } from './cardLossesFixture';
import { cardLosses, cardLossesWords, fundsVsDeposits, fundsWords, type Point } from './lossesFunds';

const p = (time: string, value: number): Point => ({ time, value });

describe('Card losses written off', () => {
  // FRED CORCCACBS checked 2026-12-14 (Q4 2009 10.54, Q3 2025 4.17, Q3 2026 3.64) plus one made-up quiet quarter;
  // DRCCLACBS Q3 2026 2.83 (FRED, 2026-12-21)
  const CO = [p('2009-10-01', 10.54), p('2021-04-01', 1.6), p('2025-07-01', 4.17), p('2026-07-01', 3.64)];
  const LATE = [p('2026-07-01', 2.83)];

  it('reads the newest quarter, its year change, its place and the peak', () => {
    const x = cardLosses(CO, LATE)!;
    // 3.64 - 4.17 = -0.53; one of four quarters (1.60) is lower -> 25%
    expect([x.quarter, x.rate, x.yearAgo, x.quarters, x.lower, x.higher, x.late]).toEqual(['2026-07-01', 3.64, 4.17, 4, 1, 2, 2.83]);
    expect(x.peak).toEqual({ quarter: '2009-10-01', rate: 10.54 });
    // a single yearly change can't be correlated
    expect(x.lag).toBeNull();
    expect(cardLossesWords(x, true)).toBe(
      'In Q3 2026 US banks wrote off credit card loans at an annual rate of 3.64% of balances, down 0.53 points from 4.17% a year earlier. Higher than in 25% of quarters since 2009; the peak was 10.54% in Q4 2009. 2.83% of card balances were 30 days or more late the same quarter.',
    );
    expect(cardLossesWords(x, false)).toMatch(/needs the card delinquency rate \(FRED DRCCLACBS\), which couldn’t be loaded right now\.$/);
    expect(cardLosses([], LATE)).toBeNull();
  });

  it('finds the lag at which write-offs follow late payments, and says what late payments did then', () => {
    // made up: late payments over 12 quarters; write-offs are exactly twice late payments two quarters earlier, so the
    // yearly changes match perfectly at a lag of 2 quarters (correlation 1)
    const lateVals = [2, 2.5, 3, 3.2, 3.1, 3.6, 4.2, 4.0, 3.5, 3.3, 3.4, 3.0];
    const q = (i: number) => `${2000 + Math.floor(i / 4)}-${String((i % 4) * 3 + 1).padStart(2, '0')}-01`;
    const late = lateVals.map((v, i) => p(q(i), v));
    const co = lateVals.slice(0, -2).map((v, i) => p(q(i + 2), 2 * v));
    const x = cardLosses(co, late)!;
    // charge-off yearly changes exist from index 6 (Q3 2001) to 11; at lag 2 each pairs with late payments' change
    // two quarters earlier: 6 pairs, correlation exactly 1
    expect(x.lag).toMatchObject({ quarters: 2, pairs: 6, from: '2001-07-01' });
    expect(x.lag!.r).toBeCloseTo(1, 12);
    expect(x.nearLag).toBeNull();
    // newest quarter Q4 2002; two quarters earlier is Q2 2002 (3.3), a year before that Q2 2001 (3.6): -0.30
    expect(x.lateChange!.quarter).toBe('2002-04-01');
    expect(x.lateChange!.change).toBeCloseTo(-0.3, 12);
    expect(cardLossesWords(x, true)).toMatch(
      /Since 2001, the yearly change in write-offs has followed the change in late payments 2 quarters earlier most closely \(correlation 1\.00 over 6 quarters\)\. Late payments were down 0\.30 points over the year to Q2 2002\. A record, not a forecast\.$/,
    );
  });
});

describe('Card losses on FRED’s full history (2026-12-21)', () => {
  it('finds write-offs following late payments by 1 to 2 quarters, the two lags too close to tell apart', () => {
    const x = cardLosses(CORCCACBS.map(([d, v]) => p(d, v)), DRCCLACBS.map(([d, v]) => p(d, v)))!;
    // checked separately in Python (statistics.correlation) on the same files: lag 0 0.723, 1 0.851, 2 0.855,
    // 3 0.768, 4 0.620; 2 is best by 0.004, within NEAR_R of 1
    expect(x.lag).toMatchObject({ quarters: 2, pairs: 137, from: '1992-07-01' });
    expect(x.lag!.r).toBeCloseTo(0.855, 3);
    expect(x.nearLag!.quarters).toBe(1);
    expect(x.nearLag!.r).toBeCloseTo(0.851, 3);
    expect(cardLossesWords(x, true)).toBe(
      'In Q3 2026 US banks wrote off credit card loans at an annual rate of 3.64% of balances, down 0.53 points from 4.17% a year earlier. Higher than in 38% of quarters since 1985; the peak was 10.54% in Q4 2009. 2.83% of card balances were 30 days or more late the same quarter. Since 1992, the yearly change in write-offs has followed the change in late payments 1 to 2 quarters earlier about equally closely (correlations 0.85 and 0.86 over about 137 quarters). Late payments were down 0.14 points over the year to Q1 2026. A record, not a forecast.',
    );
  });
});

describe('Money funds against bank deposits', () => {
  // made-up round figures on FRED's own weekdays: WRMFNS is dated Mondays, DPSACBW027SBOG Wednesdays
  const FUNDS = [p('2025-11-03', 2930), p('2026-11-02', 3040)];
  const DEPOSITS = [p('2025-11-05', 18000), p('2026-11-04', 18500)];

  it('pairs each fund week with the deposit week within 3 days and sets the two growths side by side, as printed', () => {
    const x = fundsVsDeposits(FUNDS, DEPOSITS)!;
    // 3040 / 2930 - 1 = 3.754% -> 3.8; 18500 / 18000 - 1 = 2.778% -> 2.8; gap 1.0
    expect(x.funds52).toBeCloseTo((3040 / 2930 - 1) * 100, 10);
    expect([x.week, x.depositWeek, x.deposits, x.gap, x.weeks, x.since]).toEqual(['2026-11-02', '2026-11-04', 18500, 1, 1, '2026-11-02']);
    // shares: 3040 / 18500 = 16.43%, 2930 / 18000 = 16.28%
    expect(x.share).toBeCloseTo((3040 / 18500) * 100, 10);
    expect(x.shareYearAgo).toBeCloseTo((2930 / 18000) * 100, 10);
    expect(fundsWords(x)).toBe(
      'On Nov 2, 2026 savers held $3.04 trillion in retail money market funds (+3.8% on a year), against $18.50 trillion in deposits at US commercial banks (week to Nov 4, 2026, +2.8%). Money funds grew 1.0 points faster than deposits. Retail money funds equal 16.4% of bank deposits, against 16.3% a year earlier.',
    );
  });

  it('places the gap among every week with both, and skips fund weeks with no deposit week near them', () => {
    const funds = [p('2022-01-03', 100), p('2023-01-02', 130), p('2023-06-05', 150), p('2024-01-01', 135)];
    // no deposit reading within 3 days of 2023-06-05, so that week is left out
    const deposits = [p('2022-01-05', 1000), p('2023-01-04', 1000), p('2024-01-03', 1050)];
    const x = fundsVsDeposits(funds, deposits)!;
    // 2023-01-02: +30.0 - 0.0 = +30.0; 2024-01-01: 135/130 - 1 = +3.8, 1050/1000 - 1 = +5.0 -> -1.2
    expect([x.week, x.gap, x.weeks, x.lower, x.higher, x.low, x.high]).toEqual(['2024-01-01', -1.2, 2, 0, 1, -1.2, 30]);
    expect(fundsWords(x)).toMatch(/Money funds grew 1\.2 points more slowly than deposits\. 50% of weeks since 2023 had money funds further ahead\./);
    expect(fundsVsDeposits(funds, [])).toBeNull();
  });
});
