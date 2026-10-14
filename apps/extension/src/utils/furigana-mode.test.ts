import { describe, expect, it } from 'vitest';
import { DEFAULT_FURIGANA_MODE, nextFuriganaMode, parseFuriganaMode } from './furigana-mode';

describe('nextFuriganaMode', () => {
  it('cycles always → hover → never → always', () => {
    expect(nextFuriganaMode('always')).toBe('hover');
    expect(nextFuriganaMode('hover')).toBe('never');
    expect(nextFuriganaMode('never')).toBe('always');
  });
});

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
