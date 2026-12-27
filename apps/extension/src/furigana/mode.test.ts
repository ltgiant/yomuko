import { describe, expect, it } from 'vitest';
import { DEFAULT_FURIGANA_MODE, parseFuriganaMode } from './mode';

describe('parseFuriganaMode', () => {
  it('accepts every known mode', () => {
    expect(parseFuriganaMode('always')).toBe('always');
    expect(parseFuriganaMode('hover')).toBe('hover');
    expect(parseFuriganaMode('never')).toBe('never');
  });

  it('falls back to the default for missing or corrupted storage values', () => {
    expect(DEFAULT_FURIGANA_MODE).toBe('always');
    expect(parseFuriganaMode(undefined)).toBe('always');
    expect(parseFuriganaMode('HOVER')).toBe('always');
    expect(parseFuriganaMode(42)).toBe('always');
  });
});
