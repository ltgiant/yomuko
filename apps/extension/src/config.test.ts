import { describe, expect, it } from 'vitest';
import { ANALYSIS_SOURCE, creditsUrl, webOrigin } from './config';

describe('config', () => {
  it('analyzes on the device unless the build sets WXT_ANALYSIS_SOURCE=server', () => {
    expect(ANALYSIS_SOURCE).toBe('local');
  });

  it('points the server build at the local web app unless WXT_WEB_ORIGIN is set', () => {
    expect(webOrigin()).toBe('http://localhost:3000');
    expect(creditsUrl()).toBe('http://localhost:3000/credits');
  });
});
