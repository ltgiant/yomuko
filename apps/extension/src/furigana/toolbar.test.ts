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
