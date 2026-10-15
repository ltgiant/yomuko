import { failure, invalidInput } from './http';

/** 본문 2만 자(UTF-8 최대 약 80KB)와 나머지 필드를 넉넉히 담는 크기 (워커와 같다) */
export const MAX_BODY_BYTES = 256 * 1024;

const tooLarge = () => failure(413, 'payload_too_large', '요청이 너무 큽니다');

/** 크기 상한을 지키며 JSON 본문을 읽는다. 선언된 길이와 실제로 읽은 길이를 모두 본다 */
export async function readJson(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { ok: false, response: tooLarge() };
  if (request.body === null) return { ok: false, response: invalidInput() };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return { ok: false, response: tooLarge() };
      }
      chunks.push(value);
    }
  } catch {
    // 클라이언트가 보내는 도중 끊었다
    return { ok: false, response: invalidInput() };
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, response: invalidInput() };
  }
}
