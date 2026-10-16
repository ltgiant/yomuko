import { parseWebOrigin } from './web-origin';

// 웹 앱(BFF) 출처. 빌드할 때 WXT_WEB_ORIGIN으로 정하고, 없으면 로컬 개발 서버를 쓴다
export const WEB_ORIGIN = parseWebOrigin(import.meta.env.WXT_WEB_ORIGIN as string | undefined);

/**
 * 본문 분석을 어디서 할지 (ADR-9). 기본은 확장 안의 사전(local)으로 본문을 서버에 보내지 않는다.
 * WXT_ANALYSIS_SOURCE=server로 빌드하면 웹 앱·워커 분석(문맥 풀이 포함)을 쓴다
 */
export const ANALYSIS_SOURCE: 'local' | 'server' =
  import.meta.env.WXT_ANALYSIS_SOURCE === 'server' ? 'server' : 'local';

/** 사전·라이선스 출처 페이지 (EDRDG 조건: 사전 뜻을 보여주는 화면마다 링크) */
export const CREDITS_URL = `${WEB_ORIGIN}/credits`;
