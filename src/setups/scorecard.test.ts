import { describe, expect, it } from 'vitest';
import { scorecardSentence, simSentence, skippedText, stateText, stressSentence, uniqueTimes, type ScoreRow, type ScorecardReply, type SimReply } from './scorecard';

const row = (o: Partial<ScoreRow> = {}): ScoreRow => ({ shown: 0, triggered: 0, missed: 0, open: 0, waiting: 0, closed: 0, winRate: null, avgR: null, totalR: 0, expectedR: null, enough: false, ...o });
const summary = (o: Partial<ScorecardReply['summary']> = {}): ScorecardReply['summary'] => ({
  since: Date.UTC(2026, 11, 31, 15) / 1000, all: row(), tiers: { A: row(), B: row(), C: row() }, strategies: [], late: 0, minJudge: 20, ...o,
});

describe('scorecard words', () => {
  it('says recording starts when nothing was shown yet', () => {
    expect(scorecardSentence(summary({ since: null }))).toMatch(/Recording starts with the next scan/);
  });
  it('waits for results while nothing has finished', () => {
    expect(scorecardSentence(summary({ all: row({ shown: 3 }) }))).toBe('Since Dec 31, 2026 the page has shown 3 setups before their trade began; 0 have finished. Results appear as trades finish.');
  });
  it('reports A setups against what the backtest expected, and says when it is too early', () => {
    const s = summary({ all: row({ shown: 12, closed: 6 }), tiers: { A: row({ shown: 5, closed: 4, avgR: 0.42, winRate: 0.5, expectedR: 0.3 }), B: row(), C: row() } });
    expect(scorecardSentence(s)).toBe(
      'Since Dec 31, 2026 the page has shown 12 setups before their trade began; 6 have finished. A setups averaged +0.42R a trade, 50% won (the backtest expected +0.30R). Too few to judge yet: 20 finished trades are needed.',
    );
  });
  it('words each record’s state', () => {
    const base = { key: 'k', shownAt: 0, horizon: 'swing', symbol: 'AAA', strategy: 's', strategyName: 'Pullback', direction: 1, tier: 'A' as const, late: false };
    expect(stateText({ ...base, outcome: { state: 'closed', r: 1.45, reason: 'target' } })).toBe('+1.45R · hit target');
    expect(stateText({ ...base, outcome: { state: 'closed', r: -1, reason: 'stop' } })).toBe('−1.00R · stopped out');
    expect(stateText({ ...base, outcome: { state: 'missed' } })).toBe('Never triggered');
    expect(stateText({ ...base, outcome: { state: 'open', r: 0.2 } })).toBe('In trade · +0.20R so far');
  });
});

const sim = (o: Partial<SimReply> = {}): SimReply => ({
  name: 'Pullback', side: 'long', trades: 300, account: 8000, riskPct: 0.5, maxOpen: 5, asOf: 0,
  result: { start: 8000, end: 9424, total: 0.178, yearly: 0.041, maxDrawdown: -0.082, taken: 240, skipped: { full: 55, cash: 5 }, worstStreak: 7, winRate: 0.48, exposure: 0.3, from: Date.UTC(2022, 0, 3) / 1000, to: Date.UTC(2026, 0, 2) / 1000, curve: [] },
  stress: { runs: 300, totalLow: -0.05, totalMid: 0.16, totalHigh: 0.4, worstFall: -0.19, typicalFall: -0.1, lossChance: 0.08 },
  qqq: { end: 14300, total: 0.7875, yearly: 0.156, maxDrawdown: -0.35, curve: [] },
  ...o,
});

describe('account simulation words', () => {
  it('says what the account would have done and compares it with holding QQQ', () => {
    expect(simSentence(sim())).toBe(
      'Starting with $8,000 and risking 0.5% a trade, Pullback buys would have ended at $9,424 (+17.8%, +4.1% a year) from Jan 3, 2022 to Jan 2, 2026. Largest fall −8.2%; worst run of losses 7 in a row. Holding QQQ over the same dates: $14,300 (+78.8%), largest fall −35.0%.',
    );
  });
  it('words the stress test and the skipped trades', () => {
    expect(stressSentence(sim())).toBe('In 300 reshuffled histories the middle result was +16.0% (9 in 10 between −5.0% and +40.0%); 1 in 20 had a fall worse than −19.0%, and 8% lost money.');
    expect(skippedText(sim())).toBe('Skipped 55 because 5 trades were already open and 5 for lack of cash (no margin).');
    expect(skippedText(sim({ result: { ...sim().result, skipped: { full: 0, cash: 0 } } }))).toBe('');
  });
});

describe('chart curve', () => {
  it('keeps one point per time, the last one, in order', () => {
    expect(uniqueTimes([[2, 10], [1, 5], [2, 12]])).toEqual([[1, 5], [2, 12]]);
  });
});
