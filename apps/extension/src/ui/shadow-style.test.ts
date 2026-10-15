import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyShadowStyles } from './shadow-style';

afterEach(() => {
  vi.restoreAllMocks();
});

function shadow(): ShadowRoot {
  const host = document.createElement('yomuko-test');
  document.body.append(host);
  return host.attachShadow({ mode: 'open' });
}

describe('applyShadowStyles', () => {
  it('uses a style element when the page allows it', () => {
    const root = shadow();

    applyShadowStyles(root, 'p { color: red; }');

    expect(root.querySelector('style')?.textContent).toBe('p { color: red; }');
    expect(root.adoptedStyleSheets).toHaveLength(0);
  });

  it('adopts a constructed stylesheet when the page CSP blocks inline styles', () => {
    vi.spyOn(HTMLStyleElement.prototype, 'sheet', 'get').mockReturnValue(null);
    const root = shadow();

    applyShadowStyles(root, 'p { color: red; }');

    expect(root.querySelector('style')).toBeNull();
    expect(root.adoptedStyleSheets).toHaveLength(1);
  });

  it('keeps the style element when constructed stylesheets are unavailable too', () => {
    vi.spyOn(HTMLStyleElement.prototype, 'sheet', 'get').mockReturnValue(null);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('CSSStyleSheet', function broken() {
      throw new Error('not allowed');
    });
    const root = shadow();

    applyShadowStyles(root, 'p { color: red; }');

    expect(root.querySelector('style')).not.toBeNull();
    expect(console.warn).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });
});
