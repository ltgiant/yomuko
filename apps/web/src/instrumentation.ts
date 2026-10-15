import path from 'node:path';
import { workerEnv } from './lib/worker';

/**
 * 서버가 시작할 때 한 번 불린다.
 * - 개발: 모노레포 루트 .env(SERVICE_TOKEN 등)를 서버 실행 환경에 읽어 들인다. next.config.ts의
 *   loadEnvConfig는 설정을 읽는 곳에만 적용되고 요청을 처리하는 환경까지 오지 않는다(Next 16 dev).
 * - 프로덕션: 디스크의 .env는 읽지 않고 플랫폼 환경 변수만 쓴다(개발용 값이 빈 설정을 가리지 않게).
 *   대신 설정을 한 번 확인해 로그로 알린다.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NODE_ENV === 'production') {
    if (!workerEnv.safeParse(process.env).success) {
      console.error('[web] SERVICE_TOKEN·WORKER_URL 설정이 올바르지 않습니다. 분석 API가 503을 돌려준다');
    }
    if (process.env.TRUST_PROXY !== 'true' && process.env.TRUST_PROXY !== 'false') {
      console.warn('[web] TRUST_PROXY가 비어 있습니다. 모든 요청이 하나의 rate limit을 나눠 쓴다');
    }
    return;
  }
  const { loadEnvConfig } = await import('@next/env');
  loadEnvConfig(path.resolve(process.cwd(), '../..'), true);
}
