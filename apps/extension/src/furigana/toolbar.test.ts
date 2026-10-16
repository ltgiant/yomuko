import { describe, expect, it, vi } from 'vitest';
import { OVERLAY_ATTRIBUTE } from '../text/text-map';
import { createFuriganaToolbar } from './toolbar';

describe('createFuriganaToolbar', () => {
  it('shows one pressed button for the current mode', () => {
    const toolbar = createFuriganaToolbar(document, { mode: 'hover', onSelect: () => {} });

    const pressed = [...toolbar.root.querySelectorAll('button[aria-pressed="true"]')];
    expect(pressed.map((button) => button.getAttribute('data-mode'))).toEqual(['hover']);
    expect(toolbar.host.hasAttribute(OVERLAY_ATTRIBUTE)).toBe(true);
    expect(toolbar.host.isConnected).toBe(true);
    toolbar.destroy();
  });

  it('reports clicks and follows mode changes', () => {
    const onSelect = vi.fn();
    const toolbar = createFuriganaToolbar(document, { mode: 'always', onSelect });

    toolbar.root.querySelector<HTMLButtonElement>('button[data-mode="never"]')!.click();
    toolbar.setMode('never');

    expect(onSelect).toHaveBeenCalledWith('never');
    expect(
      toolbar.root.querySelector('button[data-mode="never"]')!.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      toolbar.root.querySelector('button[data-mode="always"]')!.getAttribute('aria-pressed'),
    ).toBe('false');
    toolbar.destroy();
  });

  it('labels the group for assistive technology', () => {
    const toolbar = createFuriganaToolbar(document, { mode: 'always', onSelect: () => {} });

    const group = toolbar.root.querySelector('[role="group"]')!;
    expect(group.getAttribute('aria-label')).toBe('후리가나');
    expect(toolbar.root.querySelectorAll('button')).toHaveLength(3);
    toolbar.destroy();
  });

  it('removes itself on destroy', () => {
    const toolbar = createFuriganaToolbar(document, { mode: 'always', onSelect: () => {} });

    toolbar.destroy();

    expect(toolbar.host.isConnected).toBe(false);
  });
});

describe('toolbar toggles', () => {
  it('adds a pressed-state button for another feature', () => {
    const onToggle = vi.fn();
    const toolbar = createFuriganaToolbar(document, { mode: 'always', onSelect: () => {} });

    const toggle = toolbar.addToggle({
      label: '사전',
      title: '단어 팝업 사전 (d 키로 켜고 끄기)',
      shortcut: 'd',
      pressed: true,
      onToggle,
    });
    const button = toolbar.root.querySelector<HTMLButtonElement>('button[data-toggle="사전"]')!;

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.getAttribute('aria-keyshortcuts')).toBe('d');
    button.click();
    expect(onToggle).toHaveBeenCalledWith(false);

    toggle.setPressed(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(toolbar.root.querySelector('[role="status"]')?.textContent).toBe('사전: 끔');
    button.click();
    expect(onToggle).toHaveBeenLastCalledWith(true);

    toggle.setBusy(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toBe('사전'); // 스피너는 CSS가 그린다
    toggle.setBusy(false);
    expect(button.hasAttribute('aria-busy')).toBe(false);

    toggle.remove();
    expect(toolbar.root.querySelector('button[data-toggle="사전"]')).toBeNull();
    toolbar.destroy();
  });
});

describe('toolbar analysis status', () => {
  it('shows loading, errors with retry, and hides when ready', () => {
    const onRetry = vi.fn();
    const toolbar = createFuriganaToolbar(document, { mode: 'always', onSelect: () => {} });
    const status = () => toolbar.root.querySelector<HTMLElement>('.analysis')!;

    toolbar.setStatus({ state: 'loading' });
    expect(status().hidden).toBe(false);
    expect(status().textContent).toBe('분석 중…');
    expect(status().getAttribute('aria-busy')).toBe('true');

    toolbar.setStatus({ state: 'error', message: '서버에 연결하지 못했습니다', code: 'network', onRetry });
    expect(status().textContent).toBe('⚠ 서버에 연결하지 못했습니다(network)재시도');
    expect(status().title).toBe('오류 코드: network');
    status().querySelector('button')!.click();
    expect(onRetry).toHaveBeenCalledOnce();

    toolbar.setStatus({ state: 'error', message: '본문이 비어 있습니다' });
    expect(status().querySelector('button')).toBeNull();

    toolbar.setStatus(null);
    expect(status().hidden).toBe(true);
    toolbar.destroy();
  });
});

describe('toolbar announcements', () => {
  it('speaks through the persistent live region', () => {
    const toolbar = createFuriganaToolbar(document, { mode: 'always', onSelect: () => {} });

    toolbar.announce('번역을 표시했습니다');

    expect(toolbar.root.querySelector('[role="status"]')?.textContent).toBe('번역을 표시했습니다');
    toolbar.destroy();
  });
});
