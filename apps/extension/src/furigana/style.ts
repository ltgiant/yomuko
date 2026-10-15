import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import type { FuriganaMode } from './mode';

/** <html>에 붙이는 후리가나 모드 표시. CSS가 이 값을 보고 rt를 보이거나 숨긴다 */
export const FURIGANA_ATTRIBUTE = 'data-yomuko-furigana';

// 페이지 자체 토글(NHK `#easy-wrapper.is-no-ruby rt`)보다 우선하도록 !important를 쓴다.
// display 대신 visibility로 숨겨 줄 높이가 변하지 않게 한다(글자 위치·hit-test가 흔들리지 않음).
// 보일 때는 visible이 아닌 inherit을 써서, 페이지가 숨겨 둔 패널 안의 후리가나는 같이 숨게 둔다.
// 마우스를 올릴 수 없는 기기(터치)에서는 hover 모드를 always처럼 보인다
const CSS = `
html[${FURIGANA_ATTRIBUTE}='always'] rt { visibility: inherit !important; }
html[${FURIGANA_ATTRIBUTE}='never'] rt { visibility: hidden !important; }
html[${FURIGANA_ATTRIBUTE}='hover'] ruby:not(:hover) rt { visibility: hidden !important; }
html[${FURIGANA_ATTRIBUTE}='hover'] ruby:hover rt { visibility: inherit !important; }
@media (hover: none) {
  html[${FURIGANA_ATTRIBUTE}='hover'] ruby rt { visibility: inherit !important; }
}
`;

const STYLE_ID = 'yomuko-furigana-style';

/** 페이지에 후리가나 모드를 적용한다. null이면 페이지 원래 상태로 되돌린다 */
export function applyFuriganaMode(doc: Document, mode: FuriganaMode | null): void {
  const existing = doc.getElementById(STYLE_ID);
  if (mode === null) {
    existing?.remove();
    doc.documentElement.removeAttribute(FURIGANA_ATTRIBUTE);
    return;
  }
  if (existing === null) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute(OVERLAY_ATTRIBUTE, '');
    style.textContent = CSS;
    (doc.head ?? doc.documentElement).append(style);
  }
  doc.documentElement.setAttribute(FURIGANA_ATTRIBUTE, mode);
}
