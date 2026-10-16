import { describe, expect, it, vi } from 'vitest';
import { createDictionary } from '../dictionary/lookup';
import { testPack } from '../dictionary/test-helpers';
import { isSnapshotPayload } from './viewer';
import { createSnapshotViewer } from './viewer';
import type { SnapshotPayload } from './text-layer';

const PAYLOAD: SnapshotPayload = {
  imageUrl: 'yomuko://app/__snapshot/1.png',
  width: 1000,
  height: 2000,
  lines: [{ text: '大臣になった', x: 0, y: 0, width: 600, height: 50 }],
};

function setup() {
  const dictionary = createDictionary(
    testPack([
      { id: 1, headwords: ['大臣'], readings: ['だいじん'], senses: [[['n'], '장관']], grade: 0 },
      { id: 2, readings: ['に'], senses: [[['prt'], '에']], grade: 0 },
      {
        id: 3,
        headwords: ['成る'],
        readings: ['なる'],
        senses: [[['v5r'], '되다']],
        grade: 0,
        usuallyKana: true,
      },
    ]).source,
  );
  const root = document.createElement('main');
  const status = document.createElement('p');
  const popups: { signal: AbortSignal; text: string; creditsUrl: string | null }[] = [];
  const tracks: ((options: never) => void)[] = [];
  const startPopup = vi.fn(
    (options: {
      signal: AbortSignal;
      map: { text: string };
      creditsUrl: string | null;
      track: (options: never) => void;
    }) => {
      popups.push({ signal: options.signal, text: options.map.text, creditsUrl: options.creditsUrl });
      tracks.push(options.track);
      return { setAnalysis: () => {} };
    },
  );
  const viewer = createSnapshotViewer({
    doc: document,
    root,
    status,
    dictionary,
    viewportWidth: () => 500,
    startPopup: startPopup as never,
    measure: () => 100,
  });
  return { viewer, root, status, popups, startPopup, tracks };
}

describe('createSnapshotViewer', () => {
  it('draws the snapshot, analyzes its text on the device and starts tap lookups', async () => {
    const { viewer, root, status, popups } = setup();

    await viewer.show(PAYLOAD);

    expect(root.querySelectorAll('.line')).toHaveLength(1);
    expect(popups).toEqual([{ signal: expect.any(AbortSignal), text: '大臣になった', creditsUrl: null }]);
    expect(status.hidden).toBe(true);
  });

  it('highlights with overlay boxes (WebKit misplaces CSS highlights on stretched text)', async () => {
    const { viewer, tracks } = setup();
    await viewer.show(PAYLOAD);
    const controller = new AbortController();

    tracks[0]!({
      doc: document,
      map: { text: '', segments: [] },
      index: { words: [] },
      signal: controller.signal,
      onChange: () => {},
    } as never);

    expect(document.querySelector('yomuko-highlight')).not.toBeNull();
    controller.abort();
    expect(document.querySelector('yomuko-highlight')).toBeNull();
  });

  it('stops the previous popup when a new snapshot arrives', async () => {
    const { viewer, popups } = setup();

    await viewer.show(PAYLOAD);
    await viewer.show(PAYLOAD);

    expect(popups[0]!.signal.aborted).toBe(true);
    expect(popups[1]!.signal.aborted).toBe(false);
  });

  it('says so when the screenshot has no Japanese text', async () => {
    const { viewer, status, startPopup } = setup();

    await viewer.show({ ...PAYLOAD, lines: [] });

    expect(startPopup).not.toHaveBeenCalled();
    expect(status.hidden).toBe(false);
    expect(status.textContent).toBe('글자를 찾지 못했습니다');
  });

  it('reports a dictionary failure instead of throwing', async () => {
    const { viewer, status } = setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = createSnapshotViewer({
      doc: document,
      root: document.createElement('main'),
      status,
      dictionary: {
        lookup: async () => [],
        options: async () => {
          throw new Error('dict/i/1.json: 404');
        },
        hanja: async () => [],
      },
      viewportWidth: () => 500,
      measure: () => 100,
    });
    void viewer;

    await broken.show(PAYLOAD);

    expect(status.textContent).toBe('사전을 읽지 못했습니다');
  });
});

describe('createSnapshotViewer().fail', () => {
  it('clears the snapshot and shows the reason', async () => {
    const { viewer, root, status, popups } = setup();
    await viewer.show(PAYLOAD);

    viewer.fail('글자를 인식하지 못했습니다');

    expect(popups[0]!.signal.aborted).toBe(true);
    expect(root.childElementCount).toBe(0);
    expect(status.textContent).toBe('글자를 인식하지 못했습니다');
    expect(status.hidden).toBe(false);
  });
});

describe('isSnapshotPayload', () => {
  it('accepts only well-formed payloads from the app', () => {
    expect(isSnapshotPayload(PAYLOAD)).toBe(true);
    expect(isSnapshotPayload({ ...PAYLOAD, width: 0 })).toBe(false);
    expect(isSnapshotPayload({ ...PAYLOAD, imageUrl: 'javascript:alert(1)' })).toBe(false);
    expect(isSnapshotPayload({ ...PAYLOAD, lines: [{ text: 1 }] })).toBe(false);
    expect(isSnapshotPayload(null)).toBe(false);
  });
});
