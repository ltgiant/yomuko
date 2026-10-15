import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { loadExtensionToken } from './token';

beforeEach(() => {
  fakeBrowser.reset();
});

describe('loadExtensionToken', () => {
  it('reads the token saved by the connect page', async () => {
    await fakeBrowser.storage.local.set({ extensionToken: 'tok_123' });

    expect(await loadExtensionToken()).toBe('tok_123');
  });

  it.each([undefined, '', 42])('treats %o as signed out', async (value) => {
    await fakeBrowser.storage.local.set({ extensionToken: value });

    expect(await loadExtensionToken()).toBeNull();
  });
});
