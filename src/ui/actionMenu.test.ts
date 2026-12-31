import { describe, expect, it } from 'vitest';
import { nextIndex } from './actionMenu';

describe('action menu keys', () => {
  it('moves down and wraps', () => {
    expect(nextIndex(-1, 'ArrowDown', 3)).toBe(0);
    expect(nextIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(nextIndex(2, 'ArrowDown', 3)).toBe(0);
  });
  it('moves up and wraps', () => {
    expect(nextIndex(-1, 'ArrowUp', 3)).toBe(2);
    expect(nextIndex(0, 'ArrowUp', 3)).toBe(2);
  });
  it('jumps to the ends and ignores other keys', () => {
    expect(nextIndex(1, 'Home', 3)).toBe(0);
    expect(nextIndex(1, 'End', 3)).toBe(2);
    expect(nextIndex(1, 'a', 3)).toBe(1);
    expect(nextIndex(0, 'ArrowDown', 0)).toBe(-1);
  });
});
