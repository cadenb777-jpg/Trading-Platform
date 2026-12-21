import { describe, expect, it } from 'vitest';
import { fiscalAgoIndex, fiscalYear, withheld, withheldWords, yearAgoIndex, yearEarlier, type WithheldRow } from './withheld';

/** Every Monday-Friday from `from` to `to` (inclusive). */
function businessDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6 !== 0) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

describe('Dates', () => {
  it('finds the same date a year earlier and the fiscal year', () => {
    expect(yearEarlier('2026-12-17')).toBe('2025-12-17');
    expect(yearEarlier('2028-02-29')).toBe('2027-02-28');
    expect([fiscalYear('2026-09-30'), fiscalYear('2026-10-01'), fiscalYear('2026-12-17')]).toEqual([2026, 2027, 2027]);
    // Monday 31 March 2025 is matched with Monday 1 April 2024 (31 March 2024 is a Sunday: the first statement on or
    // after it), so both include the same payday deposits
    expect(yearAgoIndex(['2024-03-29', '2024-04-01', '2025-03-31'], 2)).toBe(1);
    // more than a week after the same date: no comparison
    expect(yearAgoIndex(['2024-04-10', '2025-03-31'], 1)).toBeNull();
  });
});

describe('Taxes withheld from pay', () => {
  // made up: 100 a business day in January-April 2024, 110 in January-March 2025, so every window that stays inside
  // one year grows 10%
  const days = [...businessDays('2024-01-01', '2024-04-30'), ...businessDays('2025-01-01', '2025-03-31')];
  const rows: WithheldRow[] = days.map((d) => ({ date: d, today: d < '2025' ? 100 : 110, mtd: 0, fytd: d < '2025' ? 800 : 1000 }));

  it('sets 20 and 60 business days against the same days a year earlier, and the fiscal year to date', () => {
    const x = withheld(rows)!;
    // Monday 2025-03-31 against Monday 2024-04-01 (the first statement on or after Sunday 31 March 2024)
    expect([x.date, x.agoDate]).toEqual(['2025-03-31', '2024-04-01']);
    expect(x.windows.map((w) => [w.days, w.sum, w.sumAgo])).toEqual([
      [20, 2200, 2000],
      [60, 6600, 6000],
    ]);
    expect(x.windows[1].growth).toBeCloseTo(10, 10);
    // fiscal 2025 began in October 2024, which these rows don't cover: no fiscal-year comparison
    expect(x.fytdGrowth).toBeNull();
    // the first day with 60 business days a year earlier is 24 March 2025: a year earlier is Sunday 24 March 2024,
    // so Monday 25 March, the 61st business day of 2024 (23 in January, 21 in February, 17 in March to the 25th);
    // 21 March 2025 is set against 21 March 2024, only the 59th. 24 March 2025 is only the 59th business day of 2025, so
    // its window still holds one 2024 day (30 April): (59 x 110 + 100) / 6000 - 1 = +9.8%; then 25-28 and 31 March at
    // +10.0%. Moves 0.17, 0, 0, 0, 0 points: median 0
    expect([x.days, x.since, x.lower, x.higher, x.low, x.high, x.dayMove]).toEqual([6, '2025-03-24', 1, 0, 9.8, 10, 0]);
    expect(x.history[0].growth).toBeCloseTo(((59 * 110 + 100) / 6000 - 1) * 100, 10);
    expect(withheldWords(x)).toBe(
      'In the 60 business days to Mar 31, 2025, $6.6 billion of income and payroll taxes was withheld from pay, +10.0% on the same days a year earlier (to Apr 1, 2024). Over the last 20 business days: +10.0%. No day since March 2025 was higher. The 60-day figure typically moves about 0.0 points from one day to the next, so a single day’s change means little. Changes in tax rates and bonus months move it too.',
    );
  });

  it('sets fiscal year to date against the same number of business days into the year before', () => {
    // fiscal 2026 to Monday 6 October 2025 holds 4 business days (1, 2, 3, 6 October); the 4th business day of fiscal
    // 2025 is Friday 4 October 2024 (1, 2, 3, 4), not Monday 7 October (5 days). 10 a day both years: flat
    const prev = businessDays('2024-10-01', '2024-10-10');
    const cur = businessDays('2025-10-01', '2025-10-06');
    const fyRows = [...prev, ...cur].map((d, k) => ({ date: d, today: 10, mtd: 0, fytd: 10 * (k < prev.length ? k + 1 : k - prev.length + 1) }));
    const dates = fyRows.map((r) => r.date);
    expect(dates[fiscalAgoIndex(dates, dates.length - 1)!]).toBe('2024-10-04');
    const x = withheld(fyRows)!;
    expect([x.fytd, x.fytdAgo, x.fytdGrowth]).toEqual([40, 40, 0]);
    expect(withheldWords(x)).toContain('Fiscal year to date: $0.0 billion, 0.0% on the same number of business days a year earlier.');
    // a fiscal year not covered from its first week is not compared (the statement's format starts in February 2023)
    expect(fiscalAgoIndex(['2023-02-14', '2023-10-02', '2024-09-30'], 2)).toBeNull();
    expect(fiscalAgoIndex(['2023-10-02', '2024-10-01', '2024-10-02'], 2)).toBeNull();
  });

  it('leaves out a year with no statement near the same date', () => {
    const gap = withheld([{ date: '2024-01-02', today: 1, mtd: 1, fytd: 1 }, { date: '2025-03-31', today: 1, mtd: 1, fytd: 1 }])!;
    expect([gap.agoDate, gap.windows.length, gap.fytdGrowth]).toEqual([null, 0, null]);
    expect(withheldWords(gap)).toBe(
      'The newest statement is for Mar 31, 2025; there is no statement within a week of the same date a year earlier to compare with. Changes in tax rates and bonus months move it too.',
    );
    expect(withheld([])).toBeNull();
  });
});
