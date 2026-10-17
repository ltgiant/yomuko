import { type OcrResult, isOcrResult } from '../snapshot/payload';
import { createLimiter, withTimeout } from './async';
import { imageFetchPolicy } from './image-url';

/**
 * 서비스 워커에서 이미지를 받아 앱(Safari 확장의 네이티브 부분)의 Vision OCR에 넘긴다.
 * 이미지는 기기 밖으로 나가지 않는다. 페이지에서는 다른 사이트 이미지의 픽셀을 읽을 수 없어
 * 확장 권한으로 직접 받는다 (받아도 되는 주소인지는 image-url이 정한다).
 *
 * 결과가 null이면 다시 해도 같은 것(글자 없음·이미지 아님·너무 큼·받으면 안 되는 주소)이라 기억하고,
 * 서버 오류·앱 실패처럼 나중에 될 수 있는 것은 예외로 넘겨 기억하지 않는다. 앱 쪽 실패는 NativeOcrError로
 * 구별한다 (앱이 없거나 고장이면 콘텐츠 스크립트가 잠시 쉰다).
 */

/** 서비스 워커가 앱 실패를 알리는 오류 코드 */
export const OCR_APP_FAILED = 'ocr_app_failed';

/** 앱(네이티브 OCR)이 없거나 답하지 못했다. 이미지 하나의 문제가 아니다 */
export class NativeOcrError extends Error {
  override readonly name = 'NativeOcrError';
}

export interface NativeOcrOptions {
  fetch(url: string, init: RequestInit): Promise<Response>;
  /** browser.runtime.sendNativeMessage (Safari는 앱 ID를 무시한다) */
  sendNative(message: { type: 'ocr'; image: string }): Promise<unknown>;
  maxBytes?: number;
  /** 이미지를 받는 시간 상한 */
  timeoutMs?: number;
  /** 앱이 답하는 시간 상한 */
  nativeTimeoutMs?: number;
  /** 모든 탭을 통틀어 동시에 받는 이미지 수와 앱에 맡기는 이미지 수 */
  maxDownloads?: number;
  maxNative?: number;
  cacheSize?: number;
}

/** 이미지 주소와 그 이미지를 요청한 페이지 주소 → OCR 결과 */
export type NativeOcr = (url: string, pageUrl: string | null) => Promise<OcrResult | null>;

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const NATIVE_TIMEOUT_MS = 30_000;
const CACHE_SIZE = 64;
const CHUNK = 0x8000;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let k = 0; k < bytes.length; k += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(k, k + CHUNK));
  }
  return btoa(binary);
}

/** 이미지가 아닌 것이 확실한 형식 (형식이 없거나 octet-stream이면 내용으로 판단한다) */
function isNotImageType(type: string): boolean {
  return type !== '' && (!/^(image\/|application\/octet-stream|binary\/)/i.test(type) || /svg/i.test(type));
}

/** 앱이 풀 수 있는 래스터 이미지의 첫 바이트 (PNG·JPEG·GIF·WebP·BMP·AVIF/HEIC) */
function isRasterImage(bytes: Uint8Array): boolean {
  const at = (offset: number, ...expected: number[]) => expected.every((v, k) => bytes[offset + k] === v);
  return (
    at(0, 0x89, 0x50, 0x4e, 0x47) ||
    at(0, 0xff, 0xd8, 0xff) ||
    at(0, 0x47, 0x49, 0x46, 0x38) ||
    (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) ||
    at(0, 0x42, 0x4d) ||
    at(4, 0x66, 0x74, 0x79, 0x70)
  );
}

/** 본문을 maxBytes까지만 받는다. 넘으면 그 자리에서 끊고 null */
async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  if (Number(response.headers.get('content-length') ?? 0) > maxBytes) {
    void response.body?.cancel().catch(() => {});
    return null;
  }
  if (response.body === null) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** 다시 해도 같은 결과인 HTTP 오류 (없음·금지 등). 그 밖의 오류는 나중에 다시 시도한다 */
function isPermanentStatus(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

export function createNativeOcr({
  fetch,
  sendNative,
  maxBytes = MAX_BYTES,
  timeoutMs = TIMEOUT_MS,
  nativeTimeoutMs = NATIVE_TIMEOUT_MS,
  maxDownloads = 4,
  maxNative = 1,
  cacheSize = CACHE_SIZE,
}: NativeOcrOptions): NativeOcr {
  const cache = new Map<string, OcrResult | null>();
  const pending = new Map<string, Promise<OcrResult | null>>();
  // 느린 서버가 앱 차례를 막지 않도록 받기와 읽기를 따로 제한한다
  const limitDownload = createLimiter(maxDownloads);
  const limitNative = createLimiter(maxNative);

  /**
   * 쿠키를 보내는 요청(같은 출처)은 리다이렉트를 따라가지 않는다. 따라가면 리다이렉트된 다른 사이트에도
   * 쿠키가 실린다. 리다이렉트면 쿠키 없이 다시 받는다
   */
  const request = async (url: string, credentials: RequestCredentials): Promise<Response> => {
    const response = await fetch(url, {
      credentials,
      redirect: credentials === 'include' ? 'manual' : 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.type !== 'opaqueredirect') return response;
    return request(url, 'omit');
  };

  const download = async (url: string, pageUrl: string | null): Promise<Uint8Array | null> => {
    const policy = imageFetchPolicy(url, pageUrl);
    if (policy === null) return null;
    const response = await request(url, policy.credentials);
    const dropBody = (): null => {
      void response.body?.cancel().catch(() => {});
      return null;
    };
    // 리다이렉트로 받으면 안 되는 주소에 닿았으면 버린다
    if (response.url && response.url !== url && imageFetchPolicy(response.url, pageUrl) === null) return dropBody();
    if (!response.ok) {
      // 쿠키 없이 받아 막힌 것은 로그인이 필요한 이미지일 수 있다. 영구로 기억하지 않는다
      const loginWall = (response.status === 401 || response.status === 403) && policy.credentials === 'omit';
      if (isPermanentStatus(response.status) && !loginWall) return dropBody();
      dropBody();
      throw new Error(`image download failed: ${response.status}`);
    }
    if (isNotImageType(response.headers.get('content-type') ?? '')) return dropBody();
    const bytes = await readCapped(response, maxBytes);
    return bytes !== null && isRasterImage(bytes) ? bytes : null;
  };

  const ask = async (image: string): Promise<OcrResult | null> => {
    let answer: { ok?: unknown; error?: unknown } | null;
    try {
      answer = (await withTimeout(sendNative({ type: 'ocr', image }), nativeTimeoutMs, 'native OCR')) as typeof answer;
    } catch (error) {
      throw new NativeOcrError(`native OCR unavailable: ${String(error)}`);
    }
    // 앱이 풀 수 없는 이미지(손상·너무 큼)는 다시 물어도 같다
    if (answer?.ok === false && answer.error === 'unreadable') return null;
    if (answer?.ok === false) throw new NativeOcrError(`native OCR failed: ${String(answer.error)}`);
    if (answer?.ok !== true || !isOcrResult(answer)) throw new NativeOcrError('native OCR answered in an unknown shape');
    const { width, height, lines } = answer;
    return { width, height, lines };
  };

  const read = async (url: string, pageUrl: string | null): Promise<OcrResult | null> => {
    const bytes = await limitDownload(() => download(url, pageUrl));
    return bytes === null ? null : limitNative(() => ask(toBase64(bytes)));
  };

  return (url, pageUrl) => {
    // 쿠키를 보내는지에 따라 받는 이미지가 다를 수 있다
    const key = `${imageFetchPolicy(url, pageUrl)?.credentials ?? 'refused'} ${url}`;
    if (cache.has(key)) return Promise.resolve(cache.get(key)!);
    const existing = pending.get(key);
    if (existing) return existing;
    const task = read(url, pageUrl).then(
      (result) => {
        pending.delete(key);
        cache.set(key, result);
        while (cache.size > cacheSize) cache.delete(cache.keys().next().value!);
        return result;
      },
      (error: unknown) => {
        pending.delete(key);
        throw error;
      },
    );
    pending.set(key, task);
    return task;
  };
}
