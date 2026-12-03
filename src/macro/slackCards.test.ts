import { describe, expect, it } from 'vitest';
import { cardRates, cardWords, quarterLabel, quarterOf, slack, slackWords, type Point } from './slackCards';

const p = (time: string, value: number): Point => ({ time, value });

// FRED, downloaded 2026-12-03. UNRATE has no October 2025 (BLS published no report); NROU is CBO's, quarterly.
const UNRATE = [p('2025-09-01', 4.4), p('2025-11-01', 4.5), p('2026-09-01', 4.2), p('2026-10-01', 4.1)];
const NROU = [p('2025-07-01', 4.4041997082688402), p('2025-10-01', 4.4018412126410702), p('2026-07-01', 4.3923719651200708), p('2026-10-01', 4.3884254145811799), p('2027-01-01', 4.38)];

describe('Unemployment against its natural rate', () => {
  it('puts each month in its quarter', () => {
    expect([quarterOf('2026-11-01'), quarterOf('2026-03'), quarterOf('2026-12-01')]).toEqual(['2026-10', '2026-01', '2026-10']);
    expect(quarterLabel('2026-07-01')).toBe('Q3 2026');
  });

  it('sets the newest month against its quarter, as printed, and names the missing month a year before', () => {
    const x = slack(UNRATE, NROU, '2026-12-03')!;
    // 4.1 - 4.388... -> 4.1 - 4.4 = -0.3 as printed; Oct 2025 has no rate
    expect([x.month, x.rate, x.natural, x.gap, x.yearAgo, x.yearAgoMissing]).toEqual(['2026-10-01', 4.1, 4.4, -0.3, null, { series: 'rate', date: '2025-10-01' }]);
    // gaps as printed: Sep 2025 4.4 - 4.4 = 0.0, Nov 2025 4.5 - 4.4 = 0.1, Sep 2026 4.2 - 4.4 = -0.2, Oct 2026 -0.3
    expect(x).toMatchObject({ months: 4, tighter: 0, looser: 3, since: '2025-09-01', low: -0.3, high: 0.1, projected: true });
    expect(slackWords(x)).toBe(
      'In October 2026 unemployment was 4.1%, against the Congressional Budget Office’s estimate of 4.4% for the rate that keeps inflation steady (a projection: this quarter isn’t over). That is 0.3 points below it: fewer people out of work than that rate, a tight labour market that can push pay and prices up. There is no comparison with a year earlier: FRED has no unemployment rate for October 2025 (it isn’t estimated). No month since 2025 was tighter. The natural rate is itself an estimate, uncertain by more than a point either way.',
    );
  });

  it('compares with a year earlier when both months are there, and reads slack above the rate', () => {
    const x = slack(UNRATE.filter((q) => q.time !== '2026-10-01'), NROU, '2026-12-03')!;
    // Q3 is over by December: no "projection" remark
    expect(x.projected).toBe(false);
    expect(slackWords(x)).not.toMatch(/projection/);
    // Sep 2026: 4.2 - 4.4 = -0.2; Sep 2025: 4.4 - 4.4 = 0.0 -> tightened
    expect([x.month, x.gap, x.yearAgo]).toEqual(['2026-09-01', -0.2, 0]);
    expect(slackWords(x)).toMatch(/A year earlier the gap was 0\.0 points, so the market has tightened since\./);
    const loose = slack([p('2025-11-01', 4.9)], NROU)!;
    expect(loose.gap).toBe(0.5);
    expect(slackWords(loose)).toMatch(/0\.5 points above it: more people out of work than that rate, slack that holds pay and prices down\./);
    // the year-earlier quarter missing from NROU is named as such
    const noQ = slack([p('2025-09-01', 4.4), p('2026-09-01', 4.2)], NROU.filter((q) => q.time !== '2025-07-01'), '2026-12-03')!;
    expect(noQ.yearAgoMissing).toEqual({ series: 'natural', date: '2025-07-01' });
    expect(slackWords(noQ)).toMatch(/FRED has no CBO estimate for Q3 2025\./);
    expect(slack(UNRATE, [])).toBeNull();
  });
});

describe('Households behind on their cards', () => {
  // FRED DRCCLACBS (card), DRCLACBS (all consumer loans) and USREC, downloaded 2026-12-03
  const CARD = [p('2000-01-01', 4.43), p('2001-01-01', 4.81), p('2006-10-01', 3.95), p('2007-10-01', 4.6), p('2025-07-01', 2.98), p('2026-07-01', 2.83)];
  const CONSUMER = [p('2025-07-01', 2.72), p('2026-07-01', 2.62)];
  const USREC = [p('2001-03-01', 0), p('2001-04-01', 1), p('2007-12-01', 0), p('2008-01-01', 1)];

  it('reads the newest quarter, its year-ago change and the year before each recession', () => {
    const x = cardRates(CARD, CONSUMER, USREC)!;
    expect([x.quarter, x.card, x.cardYearAgo, x.consumer]).toEqual(['2026-07-01', 2.83, 2.98, 2.62]);
    expect(x).toMatchObject({ quarters: 6, lower: 0, higher: 5, since: '2000-01-01' });
    // Q1 2001 (ends March, before April 2001): 4.81 - 4.43 = 0.38; Q4 2007 (before January 2008): 4.60 - 3.95 = 0.65
    expect(x.before.map((b) => [b.start, b.quarter, Number(b.change.toFixed(2))])).toEqual([
      ['2001-04-01', '2001-01-01', 0.38],
      ['2008-01-01', '2007-10-01', 0.65],
    ]);
    expect(cardWords(x, true)).toBe(
      'In Q3 2026, 2.83% of credit card balances at US banks were 30 days or more past due (2.62% of all consumer loans). That is down 0.15 points from 2.98% a year earlier. The lowest of 6 quarters since 2000. Over the year before each recession since 2000, the card rate was up 0.38 before the one starting April 2001, up 0.65 before the one starting January 2008: too few recessions to fit a warning line, so none is drawn.',
    );
    expect(cardWords(x, false)).toMatch(/The record before recessions needs the NBER recession dates \(FRED USREC\), which couldn’t be loaded right now\.$/);
  });

  it('skips a recession whose quarter before is missing, never standing in an older one', () => {
    // no Q4 2007: the quarter before January 2008 is missing, so that recession has no entry (Q4 2006 isn't used)
    const x = cardRates(CARD.filter((q) => q.time !== '2007-10-01'), [], USREC)!;
    expect(x.before.map((b) => b.start)).toEqual(['2001-04-01']);
    expect(x.consumer).toBeNull();
    expect(cardRates([], CONSUMER, USREC)).toBeNull();
    // no change over the year before a recession reads as unchanged, never "up 0.00"
    const flat = cardRates([p('2000-01-01', 3.1), p('2001-01-01', 3.1)], [], USREC)!;
    expect(cardWords(flat, true)).toMatch(/the card rate was unchanged before the one starting April 2001:/);
  });
});
