import { describe, expect, it } from 'vitest';
import { CREDITS_URL, WEB_ORIGIN } from './config';

describe('config', () => {
  it('points at the local web app unless WXT_WEB_ORIGIN is set', () => {
    expect(WEB_ORIGIN).toBe('http://localhost:3000');
    expect(CREDITS_URL).toBe('http://localhost:3000/credits');
  });
});
