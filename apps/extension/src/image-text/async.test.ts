import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLimiter, withTimeout } from './async';

afterEach(() => {
  vi.useRealTimers();
});

describe('withTimeout', () => {
  it('passes on the result when it comes in time', async () => {
    expect(await withTimeout(Promise.resolve(1), 100, 'task')).toBe(1);
    await expect(withTimeout(Promise.reject(new Error('boom')), 100, 'task')).rejects.toThrow('boom');
  });

  it('fails when the task takes too long', async () => {
    vi.useFakeTimers();
    const never = new Promise<number>(() => {});

    const result = withTimeout(never, 100, 'native OCR');
    vi.advanceTimersByTime(100);

    await expect(result).rejects.toThrow('native OCR timed out');
  });
});

describe('createLimiter', () => {
  it('runs at most the given number of tasks at a time, in order', async () => {
    const limit = createLimiter(1);
    const finish: (() => void)[] = [];
    const started: number[] = [];
    const task = (n: number) => () =>
      new Promise<number>((resolve) => {
        started.push(n);
        finish.push(() => resolve(n));
      });

    const first = limit(task(1));
    const second = limit(task(2));
    await Promise.resolve();
    expect(started).toEqual([1]);

    finish[0]!();
    expect(await first).toBe(1);
    await Promise.resolve();
    expect(started).toEqual([1, 2]);
    finish[1]!();
    expect(await second).toBe(2);
  });

  it('frees the slot when a task fails', async () => {
    const limit = createLimiter(1);

    await expect(limit(() => Promise.reject(new Error('x')))).rejects.toThrow('x');

    expect(await limit(async () => 'next')).toBe('next');
  });
});
