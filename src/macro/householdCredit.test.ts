import { describe, expect, it } from 'vitest';
import { cardLending, cardLendingWords, debtService, debtServiceWords, lendingRead, moveWords, surveyedQuarter, type Point } from './householdCredit';

const p = (time: string, value: number): Point => ({ time, value });

// FRED, downloaded 2026-12-14: TDSP (total), MDSP (mortgage) and CDSP (consumer), percent of disposable income
const TDSP = [p('2007-07-01', 15.712123), p('2007-10-01', 15.846367), p('2008-01-01', 15.775857), p('2021-01-01', 9.051457), p('2025-04-01', 11.124247), p('2026-01-01', 11.158929), p('2026-04-01', 11.111439)];
const MDSP = [p('2007-10-01', 8.951798), p('2026-04-01', 5.829946)];
const CDSP = [p('2007-10-01', 6.894569), p('2026-04-01', 5.281493)];
// NBER recession months (FRED USREC): the 2008 recession's first month is January 2008
const USREC = [p('2007-11-01', 0), p('2007-12-01', 0), p('2008-01-01', 1), p('2008-02-01', 1)];

describe('Debt payments against income', () => {
  it('reads the newest quarter as printed, with its parts, a year earlier and the peak', () => {
    const x = debtService(TDSP, MDSP, CDSP, USREC)!;
    // 5.829946 -> 5.83 and 5.281493 -> 5.28 add up to 11.111439 -> 11.11 as printed
    expect([x.quarter, x.total, x.mortgage, x.consumer, x.partsDisagree, x.yearAgo]).toEqual(['2026-04-01', 11.11, 5.83, 5.28, false, 11.12]);
    // 15.85 in Q4 2007 is the highest; January 2008 (the recession's first month) is within 6 months of October 2007
    expect([x.peak, x.low, x.peakBefore]).toEqual([{ quarter: '2007-10-01', value: 15.85 }, { quarter: '2021-01-01', value: 9.05 }, '2008-01-01']);
    // higher than 11.11: 15.71, 15.85, 15.78, 11.12, 11.16 (5 of 7); lower: 9.05
    expect(x).toMatchObject({ quarters: 7, higher: 5, lower: 1, since: '2007-07-01' });
    expect(debtServiceWords(x)).toBe(
      'In Q2 2026 households’ required payments on their debts took 11.11% of their income after tax: 5.83% on mortgages and 5.28% on consumer debt such as cards, car and student loans. That is down 0.01 points from 11.12% a year earlier. The highest since 2007 was 15.85% in Q4 2007, just before the recession that began in January 2008; today is 4.74 points below it, and 71% of quarters since 2007 were higher.',
    );
  });

  it('leaves out parts that don’t add up, a missing year-ago quarter and a recession that isn’t loaded', () => {
    const x = debtService(TDSP.filter((q) => q.time !== '2025-04-01'), [p('2026-04-01', 5.9)], CDSP, [])!;
    // 5.90 + 5.28 = 11.18, not 11.11
    expect([x.mortgage, x.consumer, x.partsDisagree, x.yearAgo, x.peakBefore]).toEqual([null, null, true, null, null]);
    expect(debtServiceWords(x)).toBe(
      'In Q2 2026 households’ required payments on their debts took 11.11% of their income after tax. The highest since 2007 was 15.85% in Q4 2007; today is 4.74 points below it, and 67% of quarters since 2007 were higher. The mortgage and consumer parts FRED sent don’t add up to the total, so they are left out.',
    );
    // one part missing: no split, and no "don't add up" either
    const one = debtService(TDSP, [], CDSP, USREC)!;
    expect([one.mortgage, one.partsDisagree, one.partsMissing]).toEqual([null, false, false]);
    // both parts loaded but without this quarter: said so
    const late = debtService(TDSP, MDSP.slice(0, 1), CDSP, USREC)!;
    expect([late.mortgage, late.partsDisagree, late.partsMissing]).toEqual([null, false, true]);
    expect(debtServiceWords(late)).toMatch(/ FRED has no mortgage and consumer split for Q2 2026 yet\.$/);
    // parts that are each right but add to 0.01 more than the total as printed (5.83 + 5.29 = 11.12) are left out
    expect(debtService(TDSP, [p('2026-04-01', 5.834)], [p('2026-04-01', 5.2861)], USREC)!.partsDisagree).toBe(true);
    // at the top of its history, and only one quarter higher
    const top = debtService([p('2024-01-01', 10), p('2025-01-01', 12), p('2026-01-01', 12.004)], [], [], [])!;
    expect(debtServiceWords(top)).toBe('In Q1 2026 households’ required payments on their debts took 12.00% of their income after tax. The same as a year earlier. The highest of 3 quarters since 2024.');
    const near = debtService([p('2024-01-01', 10), p('2025-01-01', 13), p('2026-01-01', 12)], [], [], [])!;
    expect(debtServiceWords(near)).toMatch(/today is 1\.00 points below it, and only one quarter since 2024 was higher\.$/);
    expect(debtService([], MDSP, CDSP, USREC)).toBeNull();
  });
});

describe('Banks’ card lending standards', () => {
  it('reads the survey with the same ±10 words as business lending', () => {
    expect([lendingRead(10), lendingRead(9.9), lendingRead(-10), lendingRead(-9.9)]).toEqual(['tightening', 'steady', 'easing', 'steady']);
    expect([moveWords(0.004), moveWords(0.375), moveWords(-0.12)]).toEqual(['no change', 'up 0.38 points', 'down 0.12 points']);
  });

  it('sets the newest survey against its history (FRED DRTSCLCC, downloaded 2026-12-14)', () => {
    const NET = [p('2007-07-01', -3.1), p('2007-10-01', 3.2), p('2008-01-01', 9.8), p('2021-01-01', -12.8), p('2025-04-01', 5.6), p('2026-01-01', 0), p('2026-04-01', 2), p('2026-07-01', 6.7), p('2026-10-01', 4)];
    const x = cardLending(NET, [])!;
    // tighter than 4.0: 9.8, 5.6, 6.7 (3 of 9 = 33%)
    expect(x).toMatchObject({ quarter: '2026-10-01', net: 4, previous: 6.7, read: 'steady', low: -12.8, high: 9.8, surveys: 9, tighter: 3, looser: 5, since: '2007-07-01', record: [] });
    expect(cardLendingWords(x, false)).toBe(
      'In the October 2026 survey a net 4.0% of banks tightened their standards for credit card loans (previous survey: +6.7%). Within 10 points of zero: about steady. 33% of surveys since 2007 were tighter. The record against late card payments needs the card delinquency rate (FRED DRCCLACBS), which couldn’t be loaded right now.',
    );
    // a gap before the newest survey: no "previous", never an older survey
    expect(cardLending(NET.filter((q) => q.time !== '2026-07-01'), [])!.previous).toBeNull();
    expect(cardLending([], [])).toBeNull();
  });

  it('measures each spell once, from the quarter its first survey asked about', () => {
    // the October survey (FRED 2026-10-01) asks about July to September (FRED's card rate dated 2026-07-01)
    expect(surveyedQuarter('2026-10-01')).toBe('2026-07');
    // hand-worked: 2001-04 and 2001-07 are one tightening spell (counted once, from 2001-04), then steady, easing and a
    // second tightening spell
    const NET = [p('2001-04-01', 20), p('2001-07-01', 30), p('2001-10-01', 0), p('2002-01-01', -15), p('2002-04-01', 12)];
    const CARD = [
      p('2000-01-01', 4.0), p('2000-07-01', 4.2), p('2000-10-01', 4.3), p('2001-01-01', 4.5), p('2001-07-01', 4.6),
      p('2001-10-01', 4.4), p('2002-01-01', 4.8), p('2002-07-01', 4.5), p('2002-10-01', 4.2), p('2003-01-01', 4.6),
    ];
    const x = cardLending(NET, CARD)!;
    // tightening from 2001-04 (card quarter 2001-01): before 4.5 - 4.0 = +0.5, after 4.8 - 4.5 = +0.3
    //            from 2002-04 (card quarter 2002-01): before 4.8 - 4.5 = +0.3, after 4.6 - 4.8 = -0.2
    //   -> medians +0.4 and +0.05; rose before in 2 of 2, after in 1 of 2
    // steady from 2001-10 (2001-07): +0.4 and -0.1; easing from 2002-01 (2001-10): +0.1 and -0.2
    expect(x.record.map((r) => [r.read, r.spells, r.beforeUp, r.beforeN, r.afterUp, r.afterN, Number(r.before!.toFixed(2)), Number(r.after!.toFixed(2))])).toEqual([
      ['tightening', 2, 2, 2, 1, 2, 0.4, 0.05],
      ['steady', 1, 1, 1, 0, 1, 0.4, -0.1],
      ['easing', 1, 1, 1, 0, 1, 0.1, -0.2],
    ]);
    expect([x.recordSince, x.recordUntil, x.read, x.previous]).toEqual(['2001-04-01', '2002-04-01', 'tightening', -15]);
    expect(cardLendingWords(x, true)).toBe(
      'In the April 2002 survey a net 12.0% of banks tightened their standards for credit card loans (previous survey: −15.0%). That is broad tightening (10 or more): cards are getting harder to get. 40% of surveys since 2001 were tighter. Banks began a spell of broad tightening 2 times since 2001. Late card payments had risen over the year before 2 of 2 (median up 0.40 points) and rose over the year after 1 of 2 (median up 0.05 points). Too few spells, and they point both ways, to read the survey as a warning: it is a record, not a signal.',
    );
  });

  it('starts a new spell after a gap, and says a one-sided record plainly', () => {
    // a year apart: two spells, and no "previous survey"
    const x = cardLending([p('2001-04-01', 25), p('2002-04-01', 25)], [p('2000-01-01', 4), p('2001-01-01', 4.2), p('2002-01-01', 4.6), p('2003-01-01', 4.9)])!;
    expect(x.record[0]).toMatchObject({ read: 'tightening', spells: 2, before: expect.closeTo(0.3, 10), afterUp: 2, afterN: 2 });
    expect(x.record[1]).toMatchObject({ read: 'steady', spells: 0, beforeN: 0, before: null });
    expect(cardLendingWords(x, true)).toBe(
      'In the April 2002 survey a net 25.0% of banks tightened their standards for credit card loans. That is broad tightening (10 or more): cards are getting harder to get. No survey since 2001 was tighter. Banks began a spell of broad tightening 2 times since 2001. Late card payments had risen over the year before 2 of 2 (median up 0.30 points) and rose over the year after 2 of 2 (median up 0.35 points). With 2 spells it is a record, not a warning signal.',
    );
    // card readings that never meet a survey: no record, said so
    const none = cardLending([p('2001-04-01', 25)], [p('1995-01-01', 3)])!;
    expect(none.record).toEqual([]);
    expect(cardLendingWords(none, true)).toMatch(/There is no record against late card payments: the card delinquency rate FRED sent doesn’t reach back to any survey\.$/);
  });
});
