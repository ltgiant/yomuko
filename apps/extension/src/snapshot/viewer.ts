import { analyzeLocally } from '../dictionary/local-analysis';
import type { Dictionary } from '../dictionary/lookup';
import { createHighlighter } from '../hit-test/highlight';
import { startHoverTracking } from '../hit-test/hover';
import { startDictionaryPopup } from '../popup/controller';
import { buildTextMap } from '../text/text-map';
import { type SnapshotPayload, dropFurigana, fitLines, renderSnapshot } from './text-layer';

export { isSnapshotPayload } from './payload';

export interface SnapshotViewerOptions {
  doc: Document;
  root: HTMLElement;
  /** 분석 중·오류를 알리는 줄 (준비되면 숨긴다) */
  status: HTMLElement;
  dictionary: Dictionary;
  viewportWidth(): number;
  startPopup?: typeof startDictionaryPopup;
  measure?: (line: HTMLElement) => number;
}

export interface SnapshotViewer {
  show(payload: SnapshotPayload): Promise<void>;
  /** 글자 인식 등 앱 쪽에서 실패했을 때 */
  fail(message: string): void;
}

/**
 * 스냅샷 화면: 스크린샷을 그리고, 그 글자를 확장과 같은 로컬 사전으로 분석해 탭 팝업을 붙인다.
 * 새 스냅샷이 오면 이전 팝업·하이라이트를 정리한다.
 */
export function createSnapshotViewer({
  doc,
  root,
  status,
  dictionary,
  viewportWidth,
  startPopup = startDictionaryPopup,
  measure,
}: SnapshotViewerOptions): SnapshotViewer {
  let current: AbortController | null = null;
  const say = (message: string | null): void => {
    status.hidden = message === null;
    status.textContent = message ?? '';
  };

  return {
    async show(payload) {
      current?.abort();
      const controller = new AbortController();
      current = controller;
      const shown = { ...payload, lines: dropFurigana(payload.lines) };
      const { paragraphs, lines, pieces } = renderSnapshot(doc, root, shown, {
        viewportWidth: viewportWidth(),
      });
      fitLines(pieces, measure);
      if (lines.length === 0) return say('글자를 찾지 못했습니다');
      say('분석 중…');
      const map = buildTextMap(paragraphs);
      try {
        const analysis = await analyzeLocally(map.text, dictionary);
        if (controller.signal.aborted) return;
        startPopup({
          doc,
          map,
          analysis,
          signal: controller.signal,
          creditsUrl: null,
          // 가로로 늘인 투명 글자에는 WebKit이 CSS 하이라이트를 엉뚱하게 넓게 칠한다(iOS 26.2
          // 시뮬레이터). 글자 사각형(getClientRects)으로 박스를 그린다
          track: (options) =>
            startHoverTracking({
              ...options,
              highlighter: createHighlighter(doc, { customHighlight: false }),
            }),
        });
        say(null);
      } catch (error) {
        console.error('[YomuKo] 스냅샷을 분석하지 못했습니다', error);
        if (!controller.signal.aborted) say('사전을 읽지 못했습니다');
      }
    },
    fail(message) {
      current?.abort();
      current = null;
      root.replaceChildren();
      say(message);
    },
  };
}
