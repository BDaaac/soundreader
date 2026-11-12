import { beforeEach, expect, test, vi } from 'vitest';
import type { Chapter } from '../core/model';
import { neutralAnalysis } from '../analysis/schema';
import { buildDemand } from './demand';
import { AudioEngine } from './engine';
import { MusicController } from './controller';
const mocks = vi.hoisted(() => ({
  settings: new Map<string, unknown>(),
  restore: vi.fn(),
  pick: vi.fn(),
  ambient: [
    { id: 'rain1', ambient: 'rain' },
    { id: 'rain2', ambient: 'rain' },
  ],
  tracks: [
    {
      id: 't',
      title: 'Track',
      cue: 'slice_of_life',
      setting: 'neutral',
      intensity: 1,
      reviewed: true,
      rating: 1,
      vocals: false,
    },
  ],
}));
vi.mock('../storage/repository', () => ({
  repository: {
    setting: async (key: string, fallback: unknown) =>
      mocks.settings.get(key) ?? fallback,
    setSetting: async (key: string, value: unknown) => {
      mocks.settings.set(key, value);
    },
  },
}));
vi.mock('./library', () => ({
  musicLibrary: {
    tracks: mocks.tracks,
    ambient: mocks.ambient,
    restore: mocks.restore,
    pick: mocks.pick,
  },
}));
beforeEach(() => mocks.settings.clear());
function setup(ambient: 'none' | 'rain' = 'none') {
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const transition = vi.fn(() => waiting);
  const engine = {
    onBgmEnded: undefined,
    resume: vi.fn(),
    configure: vi.fn(),
    stop: vi.fn(),
    prepare: vi.fn(),
    transition,
  } as unknown as AudioEngine;
  const controller = new MusicController(engine);
  controller.snapshot.library = true;
  const scene = neutralAnalysis({ hash: 'h', paragraphs: ['text'] } as Chapter);
  scene.scenes[0].ambient = ambient;
  controller.setScene({
    scene: scene.scenes[0],
    sceneIndex: 0,
    bookId: 'b',
    chapter: 0,
    paragraph: 0,
    chapterWords: 1000,
    demand: buildDemand({ id: 'b', title: '' }, [scene]),
  });
  return { controller, transition, finish, engine };
}
test('B1: repeated timer ticks do not cancel or restart a slow transition', async () => {
  const { controller, transition, finish } = setup();
  const start = controller.start();
  await vi.waitFor(() => expect(transition).toHaveBeenCalledTimes(1));
  for (let i = 0; i < 12; i++) await controller.tick();
  expect(transition).toHaveBeenCalledTimes(1);
  finish();
  await start;
  expect(controller.snapshot.track).toBe('Track');
  expect(mocks.settings.get('played:b')).toHaveLength(1);
  await controller.tick();
  expect(transition).toHaveBeenCalledTimes(1);
});
test('M3: first chapter uses the library without freezing a persistent palette', async () => {
  const { controller, finish } = setup();
  finish();
  await controller.start();
  expect(controller.snapshot.track).toBe('Track');
  expect(mocks.settings.has('palette:b')).toBe(false);
});

test('end of a one-shot BGM asks the matcher for the next eligible track', async () => {
  const { controller, transition, finish, engine } = setup();
  finish();
  await controller.start();
  const next = { ...mocks.tracks[0], id: 'next', title: 'Next track' };
  mocks.tracks.push(next);
  try {
    engine.onBgmEnded?.();
    await vi.waitFor(() =>
      expect(controller.snapshot.track).toBe('Next track'),
    );
    expect(transition).toHaveBeenCalledTimes(2);
    expect(transition.mock.calls[1]).toContain(next);
  } finally {
    mocks.tracks.pop();
  }
});

test('one-shot ambient completion selects another matching file', async () => {
  const { controller, engine, transition, finish } = setup('rain');
  finish();
  await controller.start();
  const calls = () =>
    (transition.mock.calls as unknown[][]).filter((c) => c[0] === 'ambient');
  const first = calls()[0][1];
  engine.onAmbientEnded?.();
  await vi.waitFor(() => expect(calls()).toHaveLength(2));
  expect(calls()[1][1]).not.toBe(first);
  expect(controller.snapshot.ambient).toBe('rain');
});

test('connect reports activation failure and treats folder cancellation quietly', async () => {
  const controller = new MusicController({
    clearLibrary: vi.fn(),
  } as unknown as AudioEngine);
  mocks.restore.mockResolvedValueOnce(false);
  expect(await controller.connect(true)).toBe(false);
  expect(controller.snapshot.status).toContain('Не удалось');
  const previous = controller.snapshot;
  mocks.pick.mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
  expect(await controller.connect()).toBe(false);
  expect(controller.snapshot).toBe(previous);
  mocks.restore.mockResolvedValueOnce(true);
  expect(await controller.connect(true)).toBe(true);
  expect(controller.snapshot.library).toBe(true);
});
test('read-aloud ducking follows current volume and restores it', () => {
  const { controller, engine } = setup();
  controller.duck(true);
  expect(engine.configure).toHaveBeenLastCalledWith(
    expect.objectContaining({ master: controller.settings.master * 0.2 }),
  );
  controller.configure(
    { ...controller.settings, master: 0.5 },
    controller.scheduler,
  );
  expect(engine.configure).toHaveBeenLastCalledWith(
    expect.objectContaining({ master: 0.1 }),
  );
  controller.duck(false);
  expect(engine.configure).toHaveBeenLastCalledWith(
    expect.objectContaining({ master: 0.5 }),
  );
});
