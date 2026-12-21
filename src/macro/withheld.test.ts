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
    // a Monday a year on is matched with the Friday before (the newest statement on or before the date)
    const dates = ['2024-03-29', '2025-03-31'];
    expect(yearAgoIndex(dates, 1)).toBe(0);
    // more than a week before the same date: no comparison
    expect(yearAgoIndex(['2024-03-20', '2025-03-31'], 1)).toBeNull();
  });
});

describe('Taxes withheld from pay', () => {
  // made up: 100 a business day through 2024, 110 in 2025, so every window that stays inside one year grows 10%
  const days = [...businessDays('2024-01-01', '2024-03-31'), ...businessDays('2025-01-01', '2025-03-31')];
  const rows: WithheldRow[] = days.map((d) => ({ date: d, today: d < '2025' ? 100 : 110, mtd: 0, fytd: d < '2025' ? 800 : 1000 }));

  it('sets 20 and 60 business days against the same days a year earlier, and the fiscal year to date', () => {
    const x = withheld(rows)!;
    // 2025-03-31 (Monday) against 2024-03-29 (the Friday before 31 March 2024)
    expect([x.date, x.agoDate]).toEqual(['2025-03-31', '2024-03-29']);
    expect(x.windows.map((w) => [w.days, w.sum, w.sumAgo])).toEqual([
      [20, 2200, 2000],
      [60, 6600, 6000],
    ]);
    expect(x.windows[1].growth).toBeCloseTo(10, 10);
    // both in fiscal year 2024 and 2025: 1000 / 800 - 1 = +25%
    expect(x.fytdGrowth).toBeCloseTo(25, 10);
    // the first day with 60 business days a year earlier is 24 March 2025: a year earlier is Sunday 24 March 2024,
    // so Friday 22 March, the 60th business day of 2024 (23 in January, 21 in February, 16 in March). 24 March 2025 is
    // only the 59th business day of 2025, so its window still holds one 2024 day: (59 x 110 + 100) / 6000 - 1 = +9.8%;
    // then 25-28 and 31 March at +10.0%. Moves 0.17, 0, 0, 0, 0 points: median 0
    expect([x.days, x.since, x.lower, x.higher, x.low, x.high, x.dayMove]).toEqual([6, '2025-03-24', 1, 0, 9.8, 10, 0]);
    expect(x.history[0].growth).toBeCloseTo(((59 * 110 + 100) / 6000 - 1) * 100, 10);
    expect(withheldWords(x)).toBe(
      'In the 60 business days to Mar 31, 2025, $6.6 billion of income and payroll taxes was withheld from pay, +10.0% on the same days a year earlier (to Mar 29, 2024). Over the last 20 business days: +10.0%. Fiscal year to date: $1.0 billion, +25.0%. No day since March 2025 was higher. The 60-day figure typically moves about 0.0 points from one day to the next, so a single day’s change means little. Changes in tax rates and bonus months move it too.',
    );
  });

  it('leaves out a fiscal year that has just started and a year with no statement near the same date', () => {
    // 1 October 2025 is fiscal 2026; a year earlier (1 October 2024) is fiscal 2025, the year before: compared
    const oct = withheld([{ date: '2024-10-01', today: 1, mtd: 1, fytd: 50 }, { date: '2025-10-01', today: 1, mtd: 1, fytd: 60 }])!;
    expect(oct.fytdGrowth).toBeCloseTo(20, 10);
    // the newest statement a year earlier is 30 September 2024, the end of fiscal 2024: not compared
    const sep = withheld([{ date: '2024-09-30', today: 1, mtd: 1, fytd: 900 }, { date: '2025-10-01', today: 1, mtd: 1, fytd: 60 }])!;
    expect(sep.fytdGrowth).toBeNull();
    const gap = withheld([{ date: '2024-01-02', today: 1, mtd: 1, fytd: 1 }, { date: '2025-03-31', today: 1, mtd: 1, fytd: 1 }])!;
    expect([gap.agoDate, gap.windows.length, gap.fytdGrowth]).toEqual([null, 0, null]);
    expect(withheldWords(gap)).toBe(
      'The newest statement is for Mar 31, 2025; there is no statement within a week of the same date a year earlier to compare with. Changes in tax rates and bonus months move it too.',
    );
    expect(withheld([])).toBeNull();
  });
});
