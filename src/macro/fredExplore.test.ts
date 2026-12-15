import { describe, expect, it } from 'vitest';
import { aggregate, freqChoices, headline, looksLikeId, periodOf, perYear, rangeStart, rebase, recessionSpans, searchPopular, toCsv, transform, yearAgo, yearBefore, type Point } from './fredExplore';

/** Monthly CPI-like levels: Jan 2024 = 100, +1 a month. */
const monthly: Point[] = Array.from({ length: 25 }, (_, i) => {
  const y = 2024 + Math.floor(i / 12);
  const m = (i % 12) + 1;
  return { time: `${y}-${String(m).padStart(2, '0')}-01`, value: 100 + i };
});

describe('year ago by date', () => {
  it('steps back one calendar year, 29 February to 28 February', () => {
    expect(yearBefore('2025-03-01')).toBe('2024-03-01');
    expect(yearBefore('2024-02-29')).toBe('2023-02-28');
  });
  it('finds the reading a year earlier', () => {
    expect(yearAgo(monthly, 12)).toBe(100); // Jan 2025 vs Jan 2024
    expect(yearAgo(monthly, 11)).toBeNull(); // Dec 2024: nothing in Dec 2023
  });
  it('gives nothing rather than a wrong month when a month is missing', () => {
    const gap = monthly.filter((p) => p.time !== '2024-03-01');
    const i = gap.findIndex((p) => p.time === '2025-03-01');
    expect(yearAgo(gap, i)).toBeNull(); // Feb 2024 is 29 days earlier: too far
  });
  it('matches weekly readings that drift a day a year', () => {
    const weekly: Point[] = [{ time: '2023-12-30', value: 9 }, { time: '2024-01-06', value: 10 }, { time: '2025-01-04', value: 12 }];
    expect(yearAgo(weekly, 2)).toBe(10); // 52 weeks back (2 days from 2024-01-04), not 53
  });
});

describe('readings per year', () => {
  it('rounds to the usual frequencies', () => {
    expect(perYear(monthly)).toBe(12);
    const q: Point[] = ['2020-01-01', '2020-04-01', '2020-07-01', '2020-10-01', '2021-01-01'].map((time, i) => ({ time, value: i }));
    expect(perYear(q)).toBe(4);
  });
});

describe('units (FRED definitions)', () => {
  it('change and % change from the reading before', () => {
    const c = transform(monthly, 'chg');
    expect(c[0]).toEqual({ time: '2024-02-01', value: 1 });
    const p = transform(monthly, 'pch');
    expect(p[0].value).toBeCloseTo(1, 10); // 101/100 - 1
  });
  it('% change from a year ago: Jan 2025 112 vs Jan 2024 100 = 12%', () => {
    const p = transform(monthly, 'pc1');
    expect(p[0]).toEqual({ time: '2025-01-01', value: expect.closeTo(12, 10) });
    expect(transform(monthly, 'ch1')[0].value).toBe(12);
  });
  it('compounded annual rate: (101/100)^12 - 1 = 12.6825%', () => {
    expect(transform(monthly, 'pca')[0].value).toBeCloseTo(12.682503, 5);
  });
  it('natural log skips readings at or below zero', () => {
    expect(transform([{ time: '2024-01-01', value: Math.E }, { time: '2024-02-01', value: 0 }], 'log')).toEqual([{ time: '2024-01-01', value: 1 }]);
  });
});

describe('frequency', () => {
  it('periods: month, quarter, year, and the Friday that ends a week', () => {
    expect(periodOf('2024-05-17', 'M')).toBe('2024-05-01');
    expect(periodOf('2024-05-17', 'Q')).toBe('2024-04-01');
    expect(periodOf('2024-05-17', 'A')).toBe('2024-01-01');
    expect(periodOf('2024-05-13', 'W')).toBe('2024-05-17'); // Monday -> that Friday
    expect(periodOf('2024-05-17', 'W')).toBe('2024-05-17');
  });
  it('averages, takes the last or sums a quarter', () => {
    const q = aggregate(monthly.slice(0, 6), 'Q');
    expect(q).toEqual([{ time: '2024-01-01', value: 101 }, { time: '2024-04-01', value: 104 }]);
    expect(aggregate(monthly.slice(0, 3), 'Q', 'eop')[0].value).toBe(102);
    expect(aggregate(monthly.slice(0, 3), 'Q', 'sum')[0].value).toBe(303);
  });
  it('never makes a series finer, and offers only coarser choices', () => {
    const q = aggregate(monthly, 'Q');
    expect(aggregate(q, 'M')).toEqual(q);
    expect(freqChoices(monthly)).toEqual(['native', 'Q', 'A']);
  });
});

describe('range, rebase, recessions, figures, CSV', () => {
  it('counts the range back from the newest reading', () => {
    expect(rangeStart('2026-11-01', '5Y')).toBe('2021-11-01');
    expect(rangeStart('2026-11-01', 'Max')).toBe('');
  });
  it('rebases to 100 at the first reading in range', () => {
    expect(rebase(monthly, '2025-01-01')[0]).toEqual({ time: '2025-01-01', value: 100 });
    expect(rebase(monthly, '2025-01-01')[12].value).toBeCloseTo((124 / 112) * 100, 10);
  });
  it('turns USREC months into spans, including one still open', () => {
    const u = [0, 1, 1, 0, 0, 1].map((v, i) => ({ time: `2020-0${i + 1}-01`, value: v }));
    expect(recessionSpans(u)).toEqual([{ start: '2020-02-01', end: '2020-03-01' }, { start: '2020-06-01', end: '2020-06-01' }]);
  });
  it('headline figures over the readings shown', () => {
    const f = headline(monthly)!;
    expect(f.latest.value).toBe(124);
    expect(f.prev?.value).toBe(123);
    expect(f.yearAgo).toBe(112);
    expect(f.low.value).toBe(100);
    expect(f.percentile).toBe(100);
  });
  it('CSV side by side by date with blanks', () => {
    const csv = toCsv([{ name: 'A, one', data: [{ time: '2024-01-01', value: 1 }] }, { name: 'B', data: [{ time: '2024-02-01', value: 2 }] }]);
    expect(csv).toBe('date,"A, one",B\n2024-01-01,1,\n2024-02-01,,2');
  });
});

describe('search without a key', () => {
  it('finds consumer price index, CPI first', () => {
    expect(searchPopular('consumer price index')[0].id).toBe('CPIAUCSL');
    expect(searchPopular('mortgage').map((s) => s.id)).toContain('MORTGAGE30US');
    expect(searchPopular('unrate')[0].id).toBe('UNRATE');
    expect(searchPopular('   ')).toEqual([]);
  });
  it('knows an id when it sees one', () => {
    expect(looksLikeId('CPIAUCSL')).toBe(true);
    expect(looksLikeId('dgs10')).toBe(true);
    expect(looksLikeId('consumer price')).toBe(false);
    expect(looksLikeId('inflation')).toBe(false);
  });
});
