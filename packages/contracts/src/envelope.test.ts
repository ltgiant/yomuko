import { describe, expect, it } from 'vitest';
import { fail, ok } from './envelope';

describe('ok', () => {
  it('wraps data with success flag and empty meta', () => {
    expect(ok({ id: 1 })).toEqual({
      success: true,
      data: { id: 1 },
      error: null,
      meta: {},
    });
  });

  it('keeps provided meta such as pagination cursor', () => {
    expect(ok([], { nextCursor: 'abc' }).meta).toEqual({ nextCursor: 'abc' });
  });

  it('does not share meta object between calls', () => {
    const a = ok(1);
    const b = ok(2);
    expect(a.meta).not.toBe(b.meta);
  });
});

describe('fail', () => {
  it('wraps error code and message with null data', () => {
    expect(fail('rate_limited', '요청이 너무 많습니다')).toEqual({
      success: false,
      data: null,
      error: { code: 'rate_limited', message: '요청이 너무 많습니다' },
      meta: {},
    });
  });
});
