import { describe, expect, it } from 'vitest';
import { outcomeOf } from './activity';

describe('activity outcomes', () => {
  it('tells a refusal, a cancellation and a failure apart', () => {
    expect(outcomeOf({ ok: true, message: 'Added RSI' })).toBe('ran');
    expect(outcomeOf({ ok: false, message: 'The owner said no, so nothing changed' })).toBe('refused');
    expect(outcomeOf({ ok: false, message: 'Stopped, so nothing changed' })).toBe('cancelled');
    expect(outcomeOf({ ok: false, message: 'Timed out before it ran, so nothing changed' })).toBe('cancelled');
    expect(outcomeOf({ ok: false, message: 'The confirmation came too late, so nothing changed.' })).toBe('cancelled');
    expect(outcomeOf({ ok: false, message: '"ZZZZ" is not a ticker symbol.' })).toBe('failed');
  });
});
