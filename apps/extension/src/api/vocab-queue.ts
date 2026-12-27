import { storage } from 'wxt/utils/storage';
import type { ApiClient, VocabSaveRequest } from './client';

export const MAX_QUEUED = 500;
/** 맨 앞 단어가 이만큼 잇달아 실패하면 뒤로 돌려 다른 단어가 막히지 않게 한다 */
export const ROTATE_AFTER = 5;

export interface QueuedVocab {
  /** 멱등 키로도 보낸다 (전송 뒤 저장 전에 워커가 끝나 다시 보내도 서버가 한 번만 반영) */
  readonly id: string;
  readonly item: VocabSaveRequest;
  readonly queuedAt: number;
  readonly attempts: number;
}

export interface EnqueueResult {
  readonly queued: number;
  /** 상한을 넘어 밀려난 가장 오래된 단어 수 */
  readonly evicted: number;
}

export interface FlushResult {
  readonly sent: number;
  readonly dropped: number;
  readonly remaining: number;
}

export interface VocabQueue {
  /** 큐에 저장하는 즉시 답하고, 전송은 뒤에서 한다 */
  enqueue(item: VocabSaveRequest): Promise<EnqueueResult>;
  /** 쌓인 단어를 순서대로 보낸다 (알람·시작 때). 앞서 예약된 전송이 끝난 뒤에 돈다 */
  flush(): Promise<FlushResult>;
}

// 브라우저를 닫아도 남도록 storage.local에 둔다 (단어 저장은 사용자의 작업이다)
// 서버 분석 빌드에서만 쓴다. 번들러가 쓰지 않는 빌드에서 뺄 수 있게 순수 표시
const queueItem = /*#__PURE__*/ storage.defineItem<unknown>('local:vocabQueue', { fallback: [] });

function isQueued(value: unknown): value is QueuedVocab {
  const entry = value as Partial<QueuedVocab> | null;
  return typeof entry?.id === 'string' && typeof entry.item?.lemma === 'string';
}

/** 저장된 큐. 깨진 값은 버린다 */
export async function loadQueue(): Promise<QueuedVocab[]> {
  const value = await queueItem.getValue();
  return Array.isArray(value) ? value.filter(isQueued) : [];
}

export interface VocabQueueOptions {
  client: ApiClient;
  maxQueued?: number;
  now?: () => number;
  newId?: () => string;
}

/**
 * 단어장 저장 오프라인 큐 (task 3.7). 서버가 명시적으로 거부한 단어만 버리고, 그 밖의 실패
 * (오프라인, 로그아웃·리다이렉트, 404, 오류 페이지)는 남겨 두고 다음 전송에서 순서대로 다시 보낸다.
 * 전송은 한 번에 하나씩만 돈다(같은 단어를 동시에 두 번 보내지 않게).
 */
export function createVocabQueue({
  client,
  maxQueued = MAX_QUEUED,
  now = Date.now,
  newId = () => crypto.randomUUID(),
}: VocabQueueOptions): VocabQueue {
  let running: Promise<unknown> = Promise.resolve();
  const serialize = <T>(task: () => Promise<T>): Promise<T> => {
    const next = running.then(task, task);
    running = next.catch(() => {});
    return next;
  };

  const flushNow = async (): Promise<FlushResult> => {
    const pass = await loadQueue();
    let queue = pass;
    let sent = 0;
    let dropped = 0;
    // 이번 차례에는 단어마다 한 번씩만 보낸다 (뒤로 돌린 단어를 곧바로 다시 보내지 않게)
    for (const entry of pass) {
      const result = await client.saveVocab({ ...entry.item, clientRequestId: entry.id });
      const rest = queue.filter((other) => other.id !== entry.id);
      if (result.ok) {
        sent += 1;
        queue = rest;
      } else if (result.error.rejected) {
        console.warn('[YomuKo] 서버가 거부한 단어를 큐에서 뺍니다', entry.item.lemma, result.error.code);
        dropped += 1;
        queue = rest;
      } else if (result.error.kind !== 'auth' && entry.attempts + 1 >= ROTATE_AFTER) {
        // 이 단어만 계속 실패한다. 뒤로 돌리고 다음 단어를 보낸다 (버리지는 않는다)
        queue = [...rest, { ...entry, attempts: 0 }];
        await queueItem.setValue(queue);
        continue;
      } else {
        queue = queue.map((other) => (other.id === entry.id ? { ...other, attempts: other.attempts + 1 } : other));
        await queueItem.setValue(queue);
        break; // 오프라인·로그아웃 등 모두에게 해당할 실패: 다음 기회에
      }
      await queueItem.setValue(queue);
    }
    return { sent, dropped, remaining: queue.length };
  };

  const flushLogged = (): Promise<FlushResult> =>
    serialize(flushNow).catch((error: unknown) => {
      console.warn('[YomuKo] 단어 저장 전송 중 오류', error);
      throw error;
    });

  return {
    async enqueue(item) {
      const stored = await serialize(async () => {
        const entry: QueuedVocab = { id: newId(), item, queuedAt: now(), attempts: 0 };
        const all = [...(await loadQueue()), entry];
        const kept = all.slice(-maxQueued);
        await queueItem.setValue(kept);
        return { queued: kept.length, evicted: all.length - kept.length };
      });
      flushLogged().catch(() => {}); // 기다리지 않는다 (content script는 바로 답을 받는다)
      return stored;
    },
    flush: flushLogged,
  };
}
