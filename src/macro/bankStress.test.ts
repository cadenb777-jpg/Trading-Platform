import { describe, expect, it } from 'vitest';
import { depositGap, depositWords, discountWindow, episodePeaks, windowWords, type Point } from './bankStress';

const p = (time: string, value: number): Point => ({ time, value });

// FRED DPSSCBW027SBOG (small banks) and DPSLCBW027SBOG (large banks), billions, weekly; downloaded 2026-12-14
const SMALL = [p('2023-03-01', 5117.5161), p('2023-03-29', 4907.0742), p('2025-12-03', 5484.6145), p('2026-11-04', 5707.3069), p('2026-12-02', 5715.7589)];
const LARGE = [p('2023-03-01', 11208.269), p('2023-03-29', 11063.0931), p('2025-12-03', 11653.5166), p('2026-11-04', 12517.615), p('2026-12-02', 12586.9222)];

describe('Deposits at small against large banks', () => {
  it('sets small banks’ deposit growth against large banks’, as printed, with the worst 4 weeks', () => {
    const x = depositGap(SMALL, LARGE)!;
    // 5715.7589 / 5484.6145 - 1 = 4.21% -> 4.2; 12586.9222 / 11653.5166 - 1 = 8.01% -> 8.0; gap 4.2 - 8.0 = -3.8
    expect(x.small52).toBeCloseTo((5715.7589 / 5484.6145 - 1) * 100, 10);
    expect([x.week, x.gap, x.weeks, x.since]).toEqual(['2026-12-02', -3.8, 1, '2026-12-02']);
    // 4 weeks to 2023-03-29: 4907.0742 / 5117.5161 - 1 = -4.11%, large 11063.0931 / 11208.269 - 1 = -1.30%
    expect(x.worst!.week).toBe('2023-03-29');
    expect(x.worst!.small).toBeCloseTo((4907.0742 / 5117.5161 - 1) * 100, 10);
    expect(depositWords(x)).toBe(
      'In the week to Dec 2, 2026 deposits at small US banks were $5.72 trillion (+4.2% on a year) and at large banks $12.59 trillion (+8.0%). Small banks’ deposits grew 3.8 points more slowly. Over the last 4 weeks: small +0.1%, large +0.6%. Small banks’ worst 4 weeks since 2023 ended Mar 29, 2023: −4.1% (large banks −1.3%).',
    );
  });

  it('never counts weeks before both series start, and places the gap among the weeks loaded', () => {
    // the small-bank series starts earlier: its first weeks (no large-bank reading) can't be the worst
    const x = depositGap([p('1985-03-06', 200), p('1985-04-03', 100), p('1985-05-01', 99), p('1986-04-30', 105), p('1987-04-29', 112)], [p('1985-04-03', 300), p('1985-05-01', 300), p('1986-04-30', 330), p('1987-04-29', 340)])!;
    // 4 weeks to 1985-05-01: small -1.0%, large 0.0% (the -50% to 1985-04-03 has no large reading 4 weeks before)
    expect(x.worst).toMatchObject({ week: '1985-05-01', small: expect.closeTo(-1, 10), large: 0 });
    // 52 weeks: 1986-04-30 small +6.1, large +10.0 -> -3.9; 1987-04-29 small +6.7, large +3.0 -> +3.7
    expect([x.gap, x.weeks, x.lower, x.higher, x.low, x.high]).toEqual([3.7, 2, 1, 0, -3.9, 3.7]);
    expect(depositWords(x)).toMatch(/Small banks’ deposits grew 3\.7 points faster\. 50% of weeks since 1986 had small banks further behind\./);
    expect(depositGap([], LARGE)).toBeNull();
  });
});

// FRED WLCFLPCL (primary credit, millions, Wednesday level); downloaded 2026-12-14, plus a quiet week in 2021
const WINDOW = [p('2002-12-18', 0), p('2008-10-29', 110737), p('2021-06-02', 1000), p('2023-03-15', 152853), p('2026-11-11', 9268), p('2026-12-09', 8859)];

describe('The discount window', () => {
  it('reads the newest week, its 4-week change, its place since 2002 and since March 2020, and past episodes', () => {
    const x = discountWindow(WINDOW)!;
    // lower than 8859: 0 and 1000 (2 of 6); since 2020-03-18: 1000 of 1000, 152853, 9268, 8859 (1 of 4)
    expect(x).toMatchObject({ week: '2026-12-09', amount: 8859, fourWeeksAgo: 9268, weeks: 6, lower: 2, higher: 3, recentWeeks: 4, recentLower: 1, since: '2002-12-18' });
    expect(windowWords(x)).toBe(
      'In the week to Dec 9, 2026 banks owed the Fed $8.9 billion borrowed through the discount window (primary credit), down $0.4 billion from 4 weeks earlier. Higher than in 33% of weeks since 2002 and 25% since March 2020, when the Fed began urging banks to use it. The biggest past episodes peaked at $152.9 billion (Mar 15, 2023) and $110.7 billion (Oct 29, 2008).',
    );
  });

  it('keeps both past episodes in a new crisis, takes one peak per episode, and says the extremes plainly', () => {
    // a new record now: past episodes are still 2023 and 2008, never today's
    const crisis = discountWindow([p('2008-10-29', 110737), p('2023-03-15', 152853), p('2026-11-11', 50000), p('2026-12-09', 200000)])!;
    expect(crisis.peaks.map((q) => q.week)).toEqual(['2023-03-15', '2008-10-29']);
    expect(windowWords(crisis)).toMatch(/up \$150\.0 billion from 4 weeks earlier\. The highest of 4 weeks since 2008\. The biggest past episodes peaked at \$152\.9 billion \(Mar 15, 2023\) and \$110\.7 billion \(Oct 29, 2008\)\.$/);
    const peaks = episodePeaks(
      [
        { week: '2023-03-15', amount: 100 },
        { week: '2023-03-22', amount: 90 },
        { week: '2021-06-02', amount: 50 },
        { week: '2008-10-29', amount: 40 },
      ],
      2,
    );
    // 2023-03-22 and 2021-06-02 are within two years of 2023-03-15: the same episode
    expect(peaks.map((q) => q.week)).toEqual(['2023-03-15', '2008-10-29']);
    expect(windowWords(discountWindow([p('2010-01-06', 5000), p('2020-01-01', 0), p('2026-12-09', 10000)])!)).toMatch(/\(primary credit\)\. The highest of 3 weeks since 2010\. The biggest past episode peaked at \$5\.0 billion \(Jan 6, 2010\)\.$/);
    expect(windowWords(discountWindow([p('2010-01-06', 5000), p('2026-12-09', 0)])!)).toMatch(/\(primary credit\)\. No week since 2010 was lower\. The biggest past episode peaked at \$5\.0 billion \(Jan 6, 2010\)\.$/);
    expect(discountWindow([])).toBeNull();
  });
});
