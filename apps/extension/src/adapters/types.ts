/** 분석을 요청할 기사. 워커의 요청 검증(source·externalId·url)과 같은 값을 쓴다. */
export interface ArticleTarget {
  /** 워커가 아는 매체 키 (services/worker의 `_ARTICLE_URLS`) */
  readonly source: string;
  readonly externalId: string;
  /** 쿼리·프래그먼트를 뺀 기사 URL */
  readonly url: string;
  /** 분석할 블록. 페이지 순서(제목 → 본문)대로 둔다 */
  readonly blocks: readonly Element[];
}

/**
 * 매체 어댑터. 매체별 URL 형식과 셀렉터는 어댑터 안에만 둔다(docs/tech_doc.md §2).
 * 구현은 `as const satisfies SourceAdapter`로 선언해 source를 리터럴 타입으로 남긴다.
 */
export interface SourceAdapter {
  readonly source: string;
  /** 이 매체의 기사 URL이면 기사 ID, 아니면 null */
  articleId(url: URL): string | null;
  /** 본문이 렌더된 기사면 분석 대상, 이용 의향 확인 게이트 등 아직이면 null */
  findArticle(doc: Document, url: URL): ArticleTarget | null;
  /**
   * 페이지 자체 후리가나 토글이 있으면 그 변화를 알린다(true = 보이기). 반환값을 부르면 그만 본다.
   * 사용자가 페이지 버튼을 누른 것도 우리 모드 선택으로 받아들이기 위함이다(task 3.3).
   */
  watchNativeFurigana?(doc: Document, onChange: (shown: boolean) => void): () => void;
}
