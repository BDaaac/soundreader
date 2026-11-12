import { afterEach, expect, test, vi } from 'vitest';
import type { Chapter } from '../core/model';
import { neutralAnalysis } from '../analysis/schema';
import { buildDemand } from './demand';
import type { AudioEngine } from './engine';
import { MusicController } from './controller';
const mocks = vi.hoisted(() => ({ settings: new Map<string, unknown>() }));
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
  musicLibrary: { tracks: [], ambient: [], restore: async () => false },
}));
vi.mock('./ostAlbum', async () => {
  const { albumLibrarySchema, ostMapSchema } = await import('./ost');
  const tracks = albumLibrarySchema.parse(
    ['a', 'b', 'c', 'd', 's1'].map((id) => ({
      id,
      title: `Трек ${id}`,
      file: `tracks/${id}.ogg`,
      cue: id === 's1' ? 'stinger' : 'comedy',
      duration: 30,
      loop: id !== 's1',
    })),
  );
  const map = ostMapSchema.parse({
    format: 'soundreader-ost-map/1',
    book: 'Фикстура',
    chapters: [
      {
        ch: 1,
        file: 'EPUB/c1.xhtml',
        paras: 45,
        scenes: [
          { p: 0, p_end: 19, cue: 'mystery', track: 'a', crossfade_ms: 2000 },
          {
            p: 20,
            p_end: 44,
            cue: 'comedy',
            track: 'b',
            stinger: 's1',
            crossfade_ms: 3500,
          },
        ],
      },
      {
        ch: 2,
        file: 'EPUB/c2.xhtml',
        paras: 45,
        scenes: [
          { p: 0, p_end: 9, cue: 'awe', track: 'not-made-yet' },
          { p: 10, p_end: 44, cue: 'awe', track: 'c', crossfade_ms: 1200 },
        ],
      },
    ],
  });
  return {
    ostAlbum: {
      tracks,
      byId: new Map(tracks.map((t) => [t.id, t])),
      map,
      summary: undefined,
      restore: async () => true,
      read: async () => new Blob(),
    },
  };
});
afterEach(() => vi.restoreAllMocks());
/** Let the tick that setScene starts finish before ticking manually. */
const settle = () => new Promise((r) => setTimeout(r, 0));
const spine = [
  { href: 'OEBPS/c1.xhtml', paragraphs: 46 },
  { href: 'OEBPS/c2.xhtml', paragraphs: 46 },
];
function setup() {
  const engine = {
    resume: vi.fn(),
    configure: vi.fn(),
    stop: vi.fn(),
    prepare: vi.fn(async () => {}),
    stinger: vi.fn(async () => 0.1),
    transition: vi.fn(async () => {}),
  };
  const controller = new MusicController(engine as unknown as AudioEngine);
  const analysis = neutralAnalysis({
    hash: 'h',
    paragraphs: ['text'],
  } as Chapter);
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const at = (chapter: number, mapParagraph: number, navigation = false) =>
    controller.setScene({
      scene: analysis.scenes[0],
      sceneIndex: 0,
      bookId: 'b',
      bookTitle: 'Фикстура',
      spine,
      chapter,
      paragraph: mapParagraph + 1,
      mapParagraph,
      navigation,
      chapterWords: 1000,
      demand: buildDemand({ id: 'b', title: '' }, [analysis]),
    });
  const advance = (ms: number) => {
    now += ms;
  };
  return { controller, engine, at, advance };
}
const played = (engine: ReturnType<typeof setup>['engine']) =>
  engine.transition.mock.calls.map((c) => {
    const [, track, , seconds] = c as unknown as [
      string,
      { id: string },
      unknown,
      number,
    ];
    return [track.id, seconds];
  });
test('map mode follows scenes with crossfades, stingers and preloads', async () => {
  const { controller, engine, at, advance } = setup();
  at(0, 5);
  expect(controller.snapshot).toMatchObject({
    mapped: true,
    cue: 'тайна',
    scene: 'Глава 1 · сцена 1 из 2',
  });
  await controller.restoreAlbum();
  controller.snapshot.album = true;
  await controller.start();
  expect(played(engine)).toEqual([['a', 1]]);
  expect(engine.prepare).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: 'b' }),
    expect.anything(),
  );
  // Reading into scene 2: waits out page flipping, then stinger + map crossfade.
  at(0, 20);
  await settle();
  await controller.tick();
  expect(played(engine)).toHaveLength(1);
  advance(1500);
  await settle();
  await controller.tick();
  expect(engine.stinger).toHaveBeenCalledWith(
    expect.objectContaining({ id: 's1', loop: null }),
    expect.anything(),
  );
  expect(played(engine)).toEqual([
    ['a', 1],
    ['b', 3.5],
  ]);
  expect(controller.transitions.at(-1)).toMatchObject({
    from: 'a',
    to: 'b',
    seconds: 3.5,
    stinger: 's1',
  });
  // Chapter 2 starts with a track that is not made yet: keep playing b.
  at(1, 0, true);
  await settle();
  await controller.tick();
  expect(played(engine)).toHaveLength(2);
  expect(controller.snapshot.status).toContain('not-made-yet');
  at(1, 12);
  advance(1500);
  await settle();
  await controller.tick();
  expect(played(engine).at(-1)).toEqual(['c', 1.2]);
  expect(controller.snapshot.track).toBe('Трек c');
});
test('skip picks another loop with the same cue', async () => {
  const { controller, engine, at } = setup();
  at(0, 25);
  controller.snapshot.album = true;
  await controller.start();
  await settle();
  await controller.skipTrack();
  expect(played(engine).map(([id]) => id)).toEqual(['b', 'c']);
});
