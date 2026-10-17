import type { Analysis } from '@yomuko/contracts';
import { type TokenIndex, indexTokens } from '../hit-test/tokens';
import type { OcrResult } from '../snapshot/payload';
import { withTimeout } from './async';
import { type ImageText, buildImageText } from './layout';

/** 이미지 하나의 글과 그 로컬 분석 */
export interface ImageTextEntry {
  readonly text: ImageText;
  readonly analysis: Analysis;
  readonly index: TokenIndex;
}

export interface ImageTextStore {
  /**
   * 이미지 주소의 글 (처음이면 OCR·분석, 일본어가 없거나 실패·취소되면 null). urgent는 사용자가 지금
   * 가리키거나 누른 이미지: 미리 읽기보다 먼저 하고 대기열이 넘쳐도 버리지 않는다 (가장 최근 하나만)
   */
  get(url: string, options?: { urgent?: boolean }): Promise<ImageTextEntry | null>;
  /** 이미 끝난 결과. 아직이면 undefined, 일본어가 없으면 null */
  peek(url: string): ImageTextEntry | null | undefined;
  /** 아직 시작하지 않은 미리 읽기를 거둔다 (화면에서 멀어진 이미지). 사용자가 기다리는 것은 둔다 */
  cancel(url: string): void;
}

export interface ImageTextStoreOptions {
  /** 네이티브(Vision) OCR. 다시 해도 같으면 null, 나중에 될 수 있는 실패는 예외 */
  ocr(url: string): Promise<OcrResult | null>;
  analyze(text: string): Promise<Analysis | null>;
  /** 꺼지면 기다리던 요청도 돌리지 않는다 */
  isEnabled?: () => boolean;
  /** 페이지를 떠나면 기다리던 요청을 모두 거둔다 */
  signal?: AbortSignal;
  /** 동시에 돌리는 OCR 수 */
  maxConcurrent?: number;
  /** 기다리게 두는 요청 수 (넘으면 가장 오래된 것을 버린다) */
  maxQueued?: number;
  /** 기억하는 이미지 수와 글자 수 (오래된 것부터 버린다) */
  maxEntries?: number;
  maxChars?: number;
  /** 분석에 넘기는 글자 수 상한 (서비스 워커의 로컬 분석 상한과 맞춘다) */
  maxTextLength?: number;
  /** 실패한 이미지를 다시 시도하기까지 */
  retryAfterMs?: number;
  /** 앱이 없거나 고장이라 잇달아 이만큼 실패하면 잠시 쉰다 */
  maxFailures?: number;
  pauseMs?: number;
  /** 이 실패가 앱 탓인지 (이미지 하나를 못 받은 것은 세지 않는다) */
  isAppFailure?: (error: unknown) => boolean;
  /** 이미지 하나를 읽고 분석하는 시간 상한 */
  timeoutMs?: number;
  now?: () => number;
}

const JAPANESE = /[ぁ-ヿ㐀-鿿]/u;

interface Job {
  readonly url: string;
  urgent: boolean;
  run(): void;
  /** 돌리지 않고 null로 끝낸다 (기억하지 않는다) */
  drop(): void;
}

/** 분석 상한에 맞춰 자른다. 문단 경계에서 자를 수 있으면 거기서 */
function limitText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf('\n', max);
  return text.slice(0, cut > 0 ? cut : max);
}

/**
 * 이미지 주소별 OCR·분석 결과. 같은 주소는 한 번만 처리하고, 동시에 너무 많이 돌리지 않으며
 * 가장 최근에 요청한 이미지(지금 보는 것일 가능성이 높다)부터 처리한다. 대기열·기억·실패 재시도에
 * 모두 상한을 두어 긴 페이지나 앱이 없는 환경에서도 배터리를 계속 쓰지 않는다.
 */
export function createImageTextStore({
  ocr,
  analyze,
  isEnabled = () => true,
  signal,
  maxConcurrent = 2,
  maxQueued = 16,
  maxEntries = 100,
  maxChars = 200_000,
  maxTextLength = 20_000,
  retryAfterMs = 60_000,
  maxFailures = 5,
  pauseMs = 5 * 60_000,
  isAppFailure = () => true,
  timeoutMs = 60_000,
  now = () => Date.now(),
}: ImageTextStoreOptions): ImageTextStore {
  const done = new Map<string, ImageTextEntry | null>();
  const pending = new Map<string, Promise<ImageTextEntry | null>>();
  const failedAt = new Map<string, number>();
  let waiting: Job[] = [];
  let running = 0;
  let chars = 0;
  let failuresInARow = 0;
  let pausedUntil = 0;

  const sizeOf = (entry: ImageTextEntry | null): number => entry?.text.text.length ?? 0;

  const remember = (url: string, entry: ImageTextEntry | null): void => {
    chars -= sizeOf(done.get(url) ?? null);
    done.delete(url);
    done.set(url, entry);
    chars += sizeOf(entry);
    while (done.size > 1 && (done.size > maxEntries || chars > maxChars)) {
      const oldest = done.keys().next().value!;
      chars -= sizeOf(done.get(oldest) ?? null);
      done.delete(oldest);
    }
  };

  const fail = (url: string, error: unknown): void => {
    failedAt.delete(url);
    failedAt.set(url, now());
    while (failedAt.size > maxEntries) failedAt.delete(failedAt.keys().next().value!);
    if (!isAppFailure(error)) return;
    failuresInARow += 1;
    if (failuresInARow >= maxFailures) {
      pausedUntil = now() + pauseMs;
      failuresInARow = 0;
    }
  };

  const process = async (url: string): Promise<ImageTextEntry | null> => {
    const result = await ocr(url);
    const text = result === null ? null : buildImageText(result);
    if (text === null || !JAPANESE.test(text.text)) return null;
    const analysis = await analyze(limitText(text.text, maxTextLength));
    // 사전을 못 읽은 것은 '글자 없음'이 아니라 실패다 (기억하지 않는다)
    if (analysis === null) throw new Error('image text analysis failed');
    return { text, analysis, index: indexTokens(analysis.tokens) };
  };

  const blocked = (): boolean => signal?.aborted === true || !isEnabled() || now() < pausedUntil;

  /** 사용자가 기다리는 것 먼저, 그다음 가장 최근 요청 */
  const next = (): Job => {
    const k = waiting.findIndex((job) => job.urgent);
    return k >= 0 ? waiting.splice(k, 1)[0]! : waiting.pop()!;
  };

  const pump = (): void => {
    while (running < maxConcurrent && waiting.length > 0) next().run();
  };

  /** 넘치면 가장 오래된 미리 읽기를 버린다 */
  const trim = (): void => {
    if (waiting.length <= maxQueued) return;
    const k = waiting.findIndex((job) => !job.urgent);
    if (k >= 0) waiting.splice(k, 1)[0]!.drop();
  };

  /** 이 요청만 사용자가 기다리는 것으로 둔다 (다른 이미지로 옮겨 가면 앞의 것은 미리 읽기가 된다) */
  const markUrgent = (url: string): void => {
    for (const job of waiting) job.urgent = job.url === url;
  };

  signal?.addEventListener(
    'abort',
    () => {
      const dropped = waiting;
      waiting = [];
      dropped.forEach((job) => job.drop());
    },
    { once: true },
  );

  return {
    peek: (url) => done.get(url),
    cancel(url) {
      const job = waiting.find((other) => other.url === url && !other.urgent);
      if (job) {
        waiting = waiting.filter((other) => other !== job);
        job.drop();
      }
    },
    get(url, { urgent = false } = {}) {
      if (done.has(url)) return Promise.resolve(done.get(url)!);
      if (urgent) markUrgent(url);
      const existing = pending.get(url);
      if (existing) return existing;
      const failed = failedAt.get(url);
      if (blocked() || (failed !== undefined && now() - failed < retryAfterMs)) return Promise.resolve(null);
      const task = new Promise<ImageTextEntry | null>((resolve) => {
        const job: Job = {
          url,
          urgent,
          drop: () => {
            pending.delete(url);
            resolve(null);
          },
          run: () => {
            if (blocked()) return job.drop();
            running += 1;
            // 결과를 넘기기 전에 정리한다 (받자마자 다시 요청하면 새로 처리하도록)
            const settle = (entry: ImageTextEntry | null, ok: boolean, failure?: unknown): void => {
              if (ok) {
                remember(url, entry);
                failedAt.delete(url);
                failuresInARow = 0;
              } else {
                fail(url, failure);
              }
              pending.delete(url);
              running -= 1;
              resolve(entry);
              pump();
            };
            withTimeout(process(url), timeoutMs, 'image text').then(
              (entry) => settle(entry, true),
              (error: unknown) => settle(null, false, error),
            );
          },
        };
        waiting.push(job);
        trim();
      });
      pending.set(url, task);
      pump();
      return task;
    },
  };
}
