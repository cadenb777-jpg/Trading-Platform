import { describe, expect, it } from 'vitest';
import { performanceRows, performanceSentence, topContributors, type PerformanceReport } from './performance';

const base: PerformanceReport = {
  from: '2025-01-02', to: '2025-06-30', days: 179, twr: 0.045, twrYearly: null, mwr: 0.03, mwrIsYearly: false, maxDrawdown: -0.08,
  startValue: 100, endValue: 156.75, moneyIn: 52.25, moneyOut: 0, dividends: 1, gain: 5.5,
  contributions: [{ symbol: 'A', gain: 7, share: 1.27 }, { symbol: 'B', gain: -1.5, share: -0.27 }, { symbol: 'C', gain: 0.4, share: 0.07 }],
  line: [], note: '', sources: [], unpriced: [],
};

describe('performance words', () => {
  it('says the return, the period and the comparison in one sentence', () => {
    expect(performanceSentence({ ...base, benchmark: { symbol: 'SPY', twr: 0.02, twrYearly: null, line: [] } })).toBe(
      'Your invested holdings returned +4.5% since Jan 2, 2025: 2.5 points ahead of the S&P 500 (SPY +2.0%).',
    );
    expect(performanceSentence({ ...base, benchmark: { symbol: 'SPY', twr: 0.07, twrYearly: null, line: [] } })).toMatch(/2\.5 points behind/);
    expect(performanceSentence({ ...base, benchmark: { symbol: 'SPY', twr: 0.0449, twrYearly: null, line: [] } })).toMatch(/about the same as/);
    expect(performanceSentence(base)).toBe('Your invested holdings returned +4.5% since Jan 2, 2025.');
  });
  it('labels a short period as a plain return and a year or more as yearly', () => {
    expect(performanceRows(base).map((r) => r.label)).toContain('Money-weighted return');
    expect(performanceRows({ ...base, mwrIsYearly: true, twrYearly: 0.04 }).map((r) => r.label)).toEqual(expect.arrayContaining(['Money-weighted return, per year', 'Time-weighted, per year']));
    expect(performanceRows({ ...base, mwr: null }).find((r) => r.label === 'Money-weighted return')!.value).toBe('—');
  });
  it('lists the best and worst contributors', () => {
    const t = topContributors(base);
    expect(t.best.map((c) => c.symbol)).toEqual(['A', 'C']);
    expect(t.worst.map((c) => c.symbol)).toEqual(['B']);
  });
});
