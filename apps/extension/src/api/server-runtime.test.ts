import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { type ServerRuntimeOptions, VOCAB_FLUSH_ALARM, startServerRuntime } from './server-runtime';
import type { VocabQueue } from './vocab-queue';

const WEB_ORIGIN = 'https://yomuko.example';

function setup(overrides: Partial<ServerRuntimeOptions> = {}) {
  const queue: VocabQueue = {
    enqueue: vi.fn(),
    flush: vi.fn(async () => ({ sent: 0, dropped: 0, remaining: 0 })),
  };
  const options: ServerRuntimeOptions = {
    webOrigin: WEB_ORIGIN,
    alarms: {
      get: vi.fn(async (_name: string): Promise<{ name: string } | undefined> => undefined),
      create: vi.fn(),
      onAlarm: { addListener: vi.fn() },
    },
    permissions: { contains: vi.fn(async () => true) },
    storageLocal: { setAccessLevel: vi.fn(async () => {}) },
    queue,
    fetch: vi.fn(async () => Response.json({ success: true, data: {} })),
    ...overrides,
  };
  const runtime = startServerRuntime(options);
  return { runtime, ...options, queue: options.queue!, fetch: options.fetch! };
}

/** 시작 때 예약된 비동기 작업(알람 확인·전송)이 끝나길 기다린다 */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** onAlarm에 등록된 리스너 */
function alarmListener(alarms: ServerRuntimeOptions['alarms']): (alarm: { name: string }) => void {
  return vi.mocked(alarms.onAlarm.addListener).mock.calls[0]![0];
}

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
});

describe('startServerRuntime', () => {
  it('resends queued words on start and schedules the 5-minute alarm once', async () => {
    const { queue, alarms } = setup();

    expect(queue.flush).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(alarms.create).toHaveBeenCalledWith(VOCAB_FLUSH_ALARM, { periodInMinutes: 5 }));
  });

  it('keeps an existing alarm so waking up does not reset the period', async () => {
    const { alarms } = setup({
      alarms: {
        get: vi.fn(async () => ({ name: VOCAB_FLUSH_ALARM })),
        create: vi.fn(),
        onAlarm: { addListener: vi.fn() },
      },
    });

    await settle();
    expect(alarms.get).toHaveBeenCalledWith(VOCAB_FLUSH_ALARM);
    expect(alarms.create).not.toHaveBeenCalled();
  });

  it('flushes again when our alarm fires and ignores other alarms', () => {
    const { queue, alarms } = setup();
    const listener = alarmListener(alarms);

    listener({ name: 'someone-else' });
    expect(queue.flush).toHaveBeenCalledOnce();
    listener({ name: VOCAB_FLUSH_ALARM });
    expect(queue.flush).toHaveBeenCalledTimes(2);
  });

  it('swallows flush failures (the queue already logged them)', async () => {
    const flush = vi.fn(async () => {
      throw new Error('offline');
    });
    const { alarms } = setup({ queue: { enqueue: vi.fn(), flush } });
    const listener = alarmListener(alarms);

    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      expect(() => listener({ name: VOCAB_FLUSH_ALARM })).not.toThrow();
      await settle();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
    expect(flush).toHaveBeenCalledTimes(2);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('keeps the extension token away from content scripts where the browser supports it', async () => {
    const { storageLocal } = setup();
    expect(storageLocal.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });

    // 지원하지 않는 브라우저(Safari 등)와 거부되는 경우 모두 조용히 넘어간다
    expect(() => setup({ storageLocal: {} })).not.toThrow();
    const rejected = setup({ storageLocal: { setAccessLevel: vi.fn(async () => { throw new Error('unsupported'); }) } });
    await settle();
    expect(rejected.storageLocal.setAccessLevel).toHaveBeenCalledOnce();
  });

  it('checks the web app host permission with the port left out (Safari rejects ports)', async () => {
    const { runtime, permissions } = setup({ webOrigin: 'http://localhost:3000' });

    expect(await runtime.hasHostPermission()).toBe(true);
    expect(permissions.contains).toHaveBeenCalledWith({ origins: ['http://localhost/*'] });
  });

  it('builds the API client against the web app origin and sends the stored extension token', async () => {
    await fakeBrowser.storage.local.set({ extensionToken: 'tok_123' });
    const { runtime, fetch } = setup();

    await runtime.client.getAnalysis(`an_${'0'.repeat(32)}`);
    expect(fetch).toHaveBeenCalledWith(`${WEB_ORIGIN}/api/analyze/an_${'0'.repeat(32)}`, expect.anything());
    const [, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer tok_123');
  });

  it('creates the offline vocabulary queue when none is given', async () => {
    const { runtime, fetch } = setup({ queue: undefined });

    expect(await runtime.queue.flush()).toEqual({ sent: 0, dropped: 0, remaining: 0 });
    expect(fetch).not.toHaveBeenCalled(); // 큐가 비어 있으면 보내지 않는다
  });
});
