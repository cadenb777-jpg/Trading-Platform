import { describe, expect, it } from 'vitest';
import { FRESH_SYNC_DAYS, isEmptyAccount, sourceTagNeeded, syncFreshness } from './accountCards';

describe('account card rules', () => {
  it('drops a source tag the name already says', () => {
    expect(sourceTagNeeded('Webull Margin ••MWR8', 'Webull')).toBe(false);
    expect(sourceTagNeeded('  webull cash', 'Webull')).toBe(false);
    expect(sourceTagNeeded('Retirement', 'Webull')).toBe(true);
  });
  it('marks syncs older than the limit as stale', () => {
    const now = 1_800_000_000;
    expect(syncFreshness(0, now)).toBeNull();
    expect(syncFreshness(now - 3600, now)).toBe('fresh');
    expect(syncFreshness(now - FRESH_SYNC_DAYS * 86400, now)).toBe('fresh');
    expect(syncFreshness(now - 16 * 86400, now)).toBe('stale');
  });
  it('only counts truly empty accounts as empty', () => {
    expect(isEmptyAccount(0, 0)).toBe(true);
    expect(isEmptyAccount(0.004, 0)).toBe(true);
    expect(isEmptyAccount(0.02, 1)).toBe(false); // a cash account with 2 cents still shows
    expect(isEmptyAccount(12, 0)).toBe(false); // cash only
  });
});
