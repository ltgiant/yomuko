import { afterEach, describe, expect, it, vi } from 'vitest';
import articleHtml from './__fixtures__/nhk-easy-article.html?raw';
import gateHtml from './__fixtures__/nhk-easy-gate.html?raw';
import { nhkEasy } from './nhk-easy';
import { waitForArticle } from './wait';

const URL_ = new URL('https://news.web.nhk/news/easy/20990101de00001/20990101de00001.html');

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function bodyRoot(doc: Document, html = ''): HTMLElement {
  const body = doc.createElement('div');
  body.id = 'js-article-body';
  body.className = 'article-body';
  body.innerHTML = html;
  return body;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('waitForArticle', () => {
  it('resolves right away when the article is already rendered', async () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');

    const target = await waitForArticle(nhkEasy, parse(articleHtml), URL_);

    expect(target?.externalId).toBe('20990101de00001');
    expect(observe).not.toHaveBeenCalled();
  });

  it('waits until the body root has text, then cleans up', async () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    const doc = parse(gateHtml);
    const settled = vi.fn();
    const pending = waitForArticle(nhkEasy, doc, URL_).then((target) => {
      settled();
      return target;
    });

    const body = bodyRoot(doc);
    doc.body.append(body);
    doc.body.append(doc.createElement('span')); // 기사와 무관한 변경
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).not.toHaveBeenCalled();

    body.innerHTML = '<p>本文です。</p>';

    expect((await pending)?.blocks).toEqual([body]);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(clear).toHaveBeenCalled();
  });

  it('gives up after the timeout and stops observing', async () => {
    vi.useFakeTimers();
    const doc = parse(gateHtml);
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');

    const pending = waitForArticle(nhkEasy, doc, URL_, { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);

    expect(await pending).toBeNull();
    expect(observe).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops and cleans up when aborted', async () => {
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, 'removeEventListener');
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const pending = waitForArticle(nhkEasy, parse(gateHtml), URL_, { signal: controller.signal });

    controller.abort();

    expect(await pending).toBeNull();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('returns null without waiting when already aborted, even if the article is there', async () => {
    const controller = new AbortController();
    controller.abort();
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');

    expect(
      await waitForArticle(nhkEasy, parse(articleHtml), URL_, { signal: controller.signal }),
    ).toBeNull();
    expect(observe).not.toHaveBeenCalled();
  });

  it('does not wait on pages that are not articles', async () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');

    expect(
      await waitForArticle(nhkEasy, parse(gateHtml), new URL('https://news.web.nhk/news/easy/')),
    ).toBeNull();
    expect(observe).not.toHaveBeenCalled();
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31])(
    'rejects a timeout of %s',
    async (timeoutMs) => {
      await expect(waitForArticle(nhkEasy, parse(gateHtml), URL_, { timeoutMs })).rejects.toThrow(
        RangeError,
      );
    },
  );
});
