import { describe, expect, it, vi } from 'vitest';
import { createHeadlessToolbar } from './headless-toolbar';

describe('createHeadlessToolbar', () => {
  it('puts nothing on the page but keeps the toolbar contract', () => {
    const toolbar = createHeadlessToolbar(document, { mode: 'always', onSelect: vi.fn() });
    const toggle = toolbar.addToggle({
      label: '사전',
      title: '사전',
      shortcut: 'd',
      pressed: true,
      onToggle: vi.fn(),
    });

    toggle.setPressed(false);
    toggle.setBusy(true);
    toggle.remove();
    toolbar.setMode('never');
    toolbar.setStatus({ state: 'loading' });
    toolbar.announce('알림');
    toolbar.destroy();

    expect(toolbar.host.isConnected).toBe(false);
    expect(document.querySelector('yomuko-toolbar')).toBeNull();
  });

  it('logs analysis errors once per message since nothing shows them', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const toolbar = createHeadlessToolbar(document, { mode: 'always', onSelect: vi.fn() });

    toolbar.setStatus({ state: 'error', message: '사전을 읽지 못했습니다', code: 'x' });
    toolbar.setStatus({ state: 'error', message: '사전을 읽지 못했습니다', code: 'x' });
    toolbar.setStatus(null);

    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
