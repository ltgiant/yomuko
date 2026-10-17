import { hostPermissionPattern, parseWebOrigin } from './web-origin';

/** 본문 분석을 어디서 할지 (ADR-9). 빌드 때 WXT_ANALYSIS_SOURCE로 정한다 */
export type AnalysisSource = 'local' | 'server';

export interface ManifestPermissions {
  permissions: string[];
  host_permissions: string[];
}

export interface ManifestPermissionsInput {
  /** WXT 빌드 대상 브라우저 (chrome, safari, firefox …) */
  browser: string;
  source: AnalysisSource;
  /** 서버 분석 빌드의 웹 앱 출처 (WXT_WEB_ORIGIN). 없으면 로컬 개발 서버 */
  webOrigin?: string | undefined;
}

/**
 * 빌드 모드별 manifest 권한. 기본인 로컬 분석 빌드에는 서버 기능에만 쓰는 것(웹 앱 출처 host 권한,
 * 단어 저장 재전송용 alarms)을 넣지 않는다. 쓰지 않는 권한·코드가 남아 있으면 스토어 심사에서
 * 사유를 묻거나 숨은·휴면 기능(App Store 심사 지침, 2026-10-16 개정판 2.5.19)으로 본다.
 */
export function manifestPermissions({ browser, source, webOrigin }: ManifestPermissionsInput): ManifestPermissions {
  const server = source === 'server';
  const safari = browser === 'safari';
  return {
    permissions: [
      'storage',
      // 오프라인이었던 단어 저장을 주기적으로 다시 보내는 알람 (서버 분석 빌드만)
      ...(server ? ['alarms'] : []),
      // Safari만: 이미지 속 글자를 앱의 Vision OCR로 읽는다. 다른 브라우저는 읽을 앱이 없다
      ...(safari ? ['nativeMessaging'] : []),
    ],
    host_permissions: [
      // 서비스 워커가 웹 앱 API를 부르는 출처 (서버 분석 빌드만). 포트는 넣지 않는다 (web-origin.ts)
      ...(server ? [hostPermissionPattern(parseWebOrigin(webOrigin))] : []),
      // Safari는 페이지 이미지를 받아 OCR하려고 모든 사이트 접근을 요청한다 (사용자가 사이트마다 허용한다)
      ...(safari ? ['http://*/*', 'https://*/*'] : []),
    ],
  };
}
