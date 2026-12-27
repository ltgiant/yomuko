import type { AnalysisSource } from './manifest-permissions';
import { parseWebOrigin } from './web-origin';

/**
 * 본문 분석을 어디서 할지 (ADR-9). 기본은 확장 안의 사전(local)으로 본문을 서버에 보내지 않는다.
 * WXT_ANALYSIS_SOURCE=server로 빌드하면 서비스 워커에 웹 앱 연동(토큰·단어 큐)이 들어간다. 기사 단위 서버 분석은
 * 콘텐츠 스크립트에서 걷어냈고(ADR-10) Phase 4에서 문단 단위로 다시 설계한다.
 * 빌드 때 상수로 접히므로 다른 쪽 코드는 번들에서 빠진다 (manifest 권한은 wxt.config.ts가 같은 값으로 가른다)
 */
export const ANALYSIS_SOURCE: AnalysisSource = import.meta.env.WXT_ANALYSIS_SOURCE === 'server' ? 'server' : 'local';

/**
 * 웹 앱(BFF) 출처. 빌드할 때 WXT_WEB_ORIGIN으로 정하고, 없으면 로컬 개발 서버를 쓴다.
 * 서버 분석 빌드에서만 부른다 (함수로 두어 로컬 빌드에는 주소가 남지 않게 한다)
 */
export const webOrigin = (): string => parseWebOrigin(import.meta.env.WXT_WEB_ORIGIN as string | undefined);
