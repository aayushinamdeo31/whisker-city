// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { detectTier, setPreferredTier } from './Quality';

afterEach(() => setPreferredTier('auto'));

describe('detectTier honours the saved choice', () => {
  it('returns the preferred tier before device sniffing', () => {
    setPreferredTier('low');
    expect(detectTier()).toBe('low');
    setPreferredTier('medium');
    expect(detectTier()).toBe('medium');
  });
  it('auto clears the preference', () => {
    setPreferredTier('low');
    setPreferredTier('auto');
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false }), configurable: true });
    expect(detectTier()).toBe('high');
  });
});
