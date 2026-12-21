import { describe, expect, it } from 'vitest';
import { fiscalYear, withheld, withheldWords, yearAgoIndex, yearEarlier, type WithheldRow } from './withheld';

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
    // both in fiscal year 2024 and 2025: 1000 / 800 - 1 = +25%
    expect(x.fytdGrowth).toBeCloseTo(25, 10);
    // the first day with 60 business days a year earlier is 24 March 2025: a year earlier is Sunday 24 March 2024,
    // so Monday 25 March, the 61st business day of 2024 (23 in January, 21 in February, 17 in March to the 25th);
    // 21 March 2025 is set against 21 March 2024, only the 59th. 24 March 2025 is only the 59th business day of 2025, so
    // its window still holds one 2024 day (30 April): (59 x 110 + 100) / 6000 - 1 = +9.8%; then 25-28 and 31 March at
    // +10.0%. Moves 0.17, 0, 0, 0, 0 points: median 0
    expect([x.days, x.since, x.lower, x.higher, x.low, x.high, x.dayMove]).toEqual([6, '2025-03-24', 1, 0, 9.8, 10, 0]);
    expect(x.history[0].growth).toBeCloseTo(((59 * 110 + 100) / 6000 - 1) * 100, 10);
    expect(withheldWords(x)).toBe(
      'In the 60 business days to Mar 31, 2025, $6.6 billion of income and payroll taxes was withheld from pay, +10.0% on the same days a year earlier (to Apr 1, 2024). Over the last 20 business days: +10.0%. Fiscal year to date: $1.0 billion, +25.0%. No day since March 2025 was higher. The 60-day figure typically moves about 0.0 points from one day to the next, so a single day’s change means little. Changes in tax rates and bonus months move it too.',
    );
  });

  it('leaves out a fiscal year that has just started and a year with no statement near the same date', () => {
    // 1 October 2025 is fiscal 2026; a year earlier (1 October 2024) is fiscal 2025, the year before: compared
    const oct = withheld([{ date: '2024-10-01', today: 1, mtd: 1, fytd: 50 }, { date: '2025-10-01', today: 1, mtd: 1, fytd: 60 }])!;
    expect(oct.fytdGrowth).toBeCloseTo(20, 10);
    // Monday 30 September 2024 (the last day of fiscal 2024) against Saturday 30 September 2023: the first statement
    // after it is Monday 2 October 2023, already fiscal 2024, so the fiscal years don't match and nothing is compared
    const sep = withheld([{ date: '2023-10-02', today: 1, mtd: 1, fytd: 5 }, { date: '2024-09-30', today: 1, mtd: 1, fytd: 900 }])!;
    expect([sep.agoDate, sep.fytdGrowth]).toEqual(['2023-10-02', null]);
    const gap = withheld([{ date: '2024-01-02', today: 1, mtd: 1, fytd: 1 }, { date: '2025-03-31', today: 1, mtd: 1, fytd: 1 }])!;
    expect([gap.agoDate, gap.windows.length, gap.fytdGrowth]).toEqual([null, 0, null]);
    expect(withheldWords(gap)).toBe(
      'The newest statement is for Mar 31, 2025; there is no statement within a week of the same date a year earlier to compare with. Changes in tax rates and bonus months move it too.',
    );
    expect(withheld([])).toBeNull();
  });
});
