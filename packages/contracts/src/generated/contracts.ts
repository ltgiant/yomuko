/* 자동 생성 파일. 직접 고치지 말고 `pnpm contracts:generate`로 다시 만든다.
 * 원천: services/worker/src/yomuko_worker/contracts.py */

export interface YomuKoContracts {
  analysis?: Analysis;
  analyzeRequest?: AnalyzeRequest;
  apiError?: ApiError;
  gloss?: Gloss;
  workerAnalyzeRequest?: WorkerAnalyzeRequest;
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "Analysis".
 */
export interface Analysis {
  analysisId: string;
  /**
   * 사전 항목 ID → 항목
   */
  dict: {
    [k: string]: DictEntry;
  };
  gloss: Gloss | null;
  glossStatus: 'pending' | 'ready' | 'failed' | 'disabled';
  sentences: Sentence[];
  tokens: Token[];
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "DictEntry".
 */
export interface DictEntry {
  headwords: string[];
  readings: string[];
  senses: DictSense[];
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "DictSense".
 */
export interface DictSense {
  en: string[];
  /**
   * 번역 전이면 비어 있다. 화면은 영어로 대신 보여준다
   */
  ko: string[];
  pos: string[];
}
/**
 * 기사별 LLM 풀이 (task 2.4). 토큰·문장 번호는 같은 분석의 i·s를 가리킨다.
 *
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "Gloss".
 */
export interface Gloss {
  grammar: GlossGrammar[];
  sentences: GlossSentence[];
  tokens: GlossToken[];
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "GlossGrammar".
 */
export interface GlossGrammar {
  explanationKo: string;
  pattern: string;
  s: number;
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "GlossSentence".
 */
export interface GlossSentence {
  s: number;
  translationKo: string;
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "GlossToken".
 */
export interface GlossToken {
  i: number;
  meaningKo: string;
  note?: string | null;
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "Sentence".
 */
export interface Sentence {
  end: number;
  s: number;
  start: number;
}
/**
 * 오프셋은 UTF-16 코드 유닛(JS 문자열 인덱스)이고 끝은 포함하지 않는다.
 *
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "Token".
 */
export interface Token {
  dictIds: number[];
  end: number;
  hanja: Hanja[];
  i: number;
  lemma: string;
  parts: Part[];
  pos: string[];
  reading: string;
  start: number;
  surface: string;
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "Hanja".
 */
export interface Hanja {
  char: string;
  ko: string[];
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "Part".
 */
export interface Part {
  end: number;
  lemma: string;
  reading: string;
  start: number;
  surface: string;
}
/**
 * 확장 → BFF 기사 분석 요청.
 *
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "AnalyzeRequest".
 */
export interface AnalyzeRequest {
  /**
   * sha256:<64자리 16진수>
   */
  contentHash: string;
  externalId: string;
  source: string;
  text: string;
  url: string;
}
/**
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "ApiError".
 */
export interface ApiError {
  code: string;
  message: string;
}
/**
 * BFF → 워커. 로그인 사용자 요청일 때만 gloss를 true로 보낸다 (LLM 비용).
 *
 * This interface was referenced by `YomuKoContracts`'s JSON-Schema
 * via the `definition` "WorkerAnalyzeRequest".
 */
export interface WorkerAnalyzeRequest {
  /**
   * sha256:<64자리 16진수>
   */
  contentHash: string;
  externalId: string;
  gloss?: boolean;
  source: string;
  text: string;
  url: string;
}
