import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type SettingStore, openSyncedSetting } from './synced';

/** storage처럼 변경을 비동기로 모든 구독자에게 알리는 가짜 저장소 */
function fakeStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<(value: T) => void>();
  const store: SettingStore<T> & { writes: T[]; external(value: T): Promise<void> } = {
    writes: [],
    load: async () => value,
    async save(next) {
      store.writes.push(next);
      value = next;
      await Promise.resolve();
      listeners.forEach((listener) => listener(next));
    },
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async external(next) {
      value = next;
      listeners.forEach((listener) => listener(next));
    },
  };
  return store;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('openSyncedSetting', () => {
  it('starts from the stored value', async () => {
    const setting = await openSyncedSetting(fakeStore('hover'), {
      fallback: 'always',
      onExternalChange: () => {},
    });

    expect(setting.get()).toBe('hover');
  });

  it('uses the fallback when loading fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = fakeStore('hover');
    store.load = () => Promise.reject(new Error('down'));

    const setting = await openSyncedSetting(store, { fallback: 'always', onExternalChange: () => {} });

    expect(setting.get()).toBe('always');
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('accepts a value that was loaded in advance', async () => {
    const setting = await openSyncedSetting(fakeStore('hover'), {
      fallback: 'always',
      initial: Promise.resolve('never'),
      onExternalChange: () => {},
    });

    expect(setting.get()).toBe('never');
  });

  it('changes at once but saves only the last value of a burst', async () => {
    const store = fakeStore('a');
    const setting = await openSyncedSetting(store, {
      fallback: 'a',
      saveDelayMs: 100,
      onExternalChange: () => {},
    });

    setting.set('b');
    setting.set('c');
    expect(setting.get()).toBe('c');
    await vi.advanceTimersByTimeAsync(100);

    expect(store.writes).toEqual(['c']);
  });

  it('ignores the echo of its own writes but follows other tabs', async () => {
    const store = fakeStore('a');
    const external = vi.fn();
    const setting = await openSyncedSetting(store, {
      fallback: 'a',
      saveDelayMs: 0,
      onExternalChange: external,
    });

    setting.set('b');
    await vi.advanceTimersByTimeAsync(0);
    setting.set('c'); // 'b'의 저장 알림이 늦게 와도 되돌아가지 않는다
    await vi.advanceTimersByTimeAsync(0);
    expect(external).not.toHaveBeenCalled();
    expect(setting.get()).toBe('c');

    await vi.advanceTimersByTimeAsync(5000);
    await store.external('d');
    expect(external).toHaveBeenCalledWith('d');
    expect(setting.get()).toBe('d');
  });

  it('does not report external changes that match the current value', async () => {
    const store = fakeStore('a');
    const external = vi.fn();
    await openSyncedSetting(store, { fallback: 'a', onExternalChange: external });

    await store.external('a');

    expect(external).not.toHaveBeenCalled();
  });

  it('keeps the new value when saving fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = fakeStore('a');
    store.save = () => Promise.reject(new Error('quota'));
    const setting = await openSyncedSetting(store, {
      fallback: 'a',
      saveDelayMs: 0,
      onExternalChange: () => {},
    });

    setting.set('b');
    await vi.advanceTimersByTimeAsync(0);

    expect(setting.get()).toBe('b');
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('stops saving and watching when disposed, even if unwatching throws', async () => {
    const store = fakeStore('a');
    store.watch = () => () => {
      throw new Error('Extension context invalidated.');
    };
    const setting = await openSyncedSetting(store, {
      fallback: 'a',
      saveDelayMs: 100,
      onExternalChange: () => {},
    });

    setting.set('b');
    expect(() => setting.dispose()).not.toThrow();
    await vi.advanceTimersByTimeAsync(200);

    expect(store.writes).toEqual([]);
  });
});
