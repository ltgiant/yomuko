import { describe, expect, it } from 'vitest';
import { createRateLimiter } from './rate-limit';

describe('createRateLimiter', () => {
  it('allows up to the limit per key within the window', () => {
    let now = 0;
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => now });

    expect(limiter.take('a')).toEqual({ allowed: true });
    expect(limiter.take('a')).toEqual({ allowed: true });
    expect(limiter.take('a')).toEqual({ allowed: false, retryAfterMs: 1000 });
    expect(limiter.take('b')).toEqual({ allowed: true }); // 키마다 따로 센다

    now = 400;
    expect(limiter.take('a')).toEqual({ allowed: false, retryAfterMs: 600 });
    now = 1000;
    expect(limiter.take('a')).toEqual({ allowed: true });
  });

  it('forgets idle keys so memory stays bounded', () => {
    let now = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, maxKeys: 2, now: () => now });

    limiter.take('a');
    limiter.take('b');
    now = 2000;
    limiter.take('c');

    expect(limiter.size()).toBeLessThanOrEqual(2);
  });

  it('drops the oldest key when full of active keys', () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, maxKeys: 2, now: () => 0 });

    limiter.take('a');
    limiter.take('b');
    limiter.take('c');

    expect(limiter.size()).toBe(2);
    expect(limiter.take('a')).toEqual({ allowed: true }); // a는 밀려났다
  });
});
