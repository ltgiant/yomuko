import { describe, expect, it } from 'vitest';
import { fixtureAnalysis } from '../hit-test/test-helpers';
import { isAnalysis } from './messenger';

describe('isAnalysis', () => {
  it('accepts an analysis', () => {
    expect(isAnalysis(fixtureAnalysis)).toBe(true);
  });

  it('rejects values that are not analyses', () => {
    expect(isAnalysis(null)).toBe(false);
    expect(isAnalysis({ tokens: [], sentences: [], glossStatus: 'disabled' })).toBe(false);
    expect(isAnalysis({ ...fixtureAnalysis, tokens: 'x' })).toBe(false);
    expect(isAnalysis({ ...fixtureAnalysis, glossStatus: undefined })).toBe(false);
  });
});
