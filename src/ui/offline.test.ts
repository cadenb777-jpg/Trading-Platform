import { describe, expect, it } from 'vitest';
import { HELPER_NOT_RUNNING } from '../data/schwab';
import { isOfflineText, quietText } from './offline';

describe('offline messages', () => {
  it('recognises the helper-offline message, with or without a prefix', () => {
    expect(isOfflineText(HELPER_NOT_RUNNING)).toBe(true);
    expect(isOfflineText(`Working orders unavailable: ${HELPER_NOT_RUNNING}`)).toBe(true);
    expect(isOfflineText('The helper isn’t running on this computer, so it can’t check for updates.')).toBe(true);
    expect(isOfflineText('Schwab refused the request (429)')).toBe(false);
    expect(isOfflineText('')).toBe(false);
  });
  it('keeps the page’s own prefix in the short line', () => {
    expect(quietText(HELPER_NOT_RUNNING)).toBe('Waiting for the helper on this computer.');
    expect(quietText(`Working orders unavailable: ${HELPER_NOT_RUNNING}`)).toBe('Working orders unavailable: waiting for the helper.');
    expect(quietText(`Couldn't load AAPL: the helper isn't running on this computer.`)).toBe("Couldn't load AAPL: waiting for the helper.");
  });
});
