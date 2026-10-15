import { parseWebOrigin } from './web-origin';

// 웹 앱(BFF) 출처. 빌드할 때 WXT_WEB_ORIGIN으로 정하고, 없으면 로컬 개발 서버를 쓴다
export const WEB_ORIGIN = parseWebOrigin(import.meta.env.WXT_WEB_ORIGIN as string | undefined);

/** 사전·라이선스 출처 페이지 (EDRDG 조건: 사전 뜻을 보여주는 화면마다 링크) */
export const CREDITS_URL = `${WEB_ORIGIN}/credits`;
