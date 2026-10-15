/**
 * Shadow DOM에 스타일을 넣는다. 인라인 <style>을 먼저 쓰고, 페이지 CSP가 막으면(sheet가 없음)
 * 생성한 스타일시트(adoptedStyleSheets)로 바꾼다. 둘 다 안 되면 경고를 남기고 <style>을 둔다.
 */
export function applyShadowStyles(root: ShadowRoot, css: string): void {
  const style = root.ownerDocument.createElement('style');
  style.textContent = css;
  root.append(style);
  if (style.sheet !== null) return;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    style.remove();
  } catch (error) {
    console.warn('[YomuKo] 페이지 정책 때문에 스타일을 넣지 못했습니다', error);
  }
}
