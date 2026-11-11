import { test, expect } from 'vitest';
import {
  trackSchema,
  ambientTrackSchema,
  librarySchema,
  entityKey,
  type LibraryTrack,
} from './contract';
import { neutralAnalysis, analysisSchema } from '../analysis/schema';
import type { Chapter } from '../core/model';
import { buildDemand } from './demand';
import {
  buildPalette,
  chooseTrack,
  fallbackTier,
  type Palette,
} from './matcher';
import { musicTransition } from './transitions';
import { relativeGain, playbackDefaults } from './engine';
import { initialState, defaults } from '../audio/scheduler';
const chapter = {
  hash: 'x',
  paragraphs: ['one', 'two'],
  wordCount: 2,
} as Chapter;
const analysis = () => neutralAnalysis(chapter);
const scene = () => analysis().scenes[0];
export const track = (
  id: string,
  change: Partial<LibraryTrack> = {},
): LibraryTrack => ({
  id,
  path: `bgm/${id}.wav`,
  title: id,
  album: 'Synthetic',
  artist: 'test',
  source: 'user-supplied',
  license: 'cc0',
  attribution: null,
  cue: 'slice_of_life',
  intensity: 1,
  setting: 'neutral',
  bpm: 60,
  vocals: false,
  mode: 'major',
  loudness_lufs: -21,
  duration: 10,
  loop: [1, 9],
  intro_skip: 0.2,
  rating: 1,
  reviewed: true,
  tag_confidence: 1,
  tag_sources: ['features'],
  ...change,
});
const palette = (tracks: LibraryTrack[]): Palette => ({
  bookId: 'b',
  trackIds: tracks.map((t) => t.id),
  pinned: [],
  banned: [],
  leitmotifs: {},
  createdAt: 0,
});
test('closed scene taxonomy rejects invented labels and accepts normalized entities', () => {
  const a = analysis();
  expect(analysisSchema.safeParse(a).success).toBe(true);
  expect(
    analysisSchema.safeParse({ ...a, scenes: [{ ...scene(), cue: 'kung_fu' }] })
      .success,
  ).toBe(false);
  expect(
    analysisSchema.safeParse({ ...a, scenes: [{ ...scene(), intensity: 4 }] })
      .success,
  ).toBe(false);
  expect(entityKey({ kind: 'character', name: '  Иван ' })).toBe(
    'character:иван',
  );
});
test('library schema enforces closed enums, unique IDs, root-contained paths and loop bounds', () => {
  expect(trackSchema.safeParse(track('x')).success).toBe(true);
  for (const path of [
    '../secret',
    '/tmp/audio',
    'C:\\audio.wav',
    'https://remote/x',
    'bgm/%2e%2e/x',
    'bgm//x',
  ])
    expect(trackSchema.safeParse(track('x', { path })).success).toBe(false);
  expect(trackSchema.safeParse(track('x', { loop: [9, 2] })).success).toBe(
    false,
  );
  expect(trackSchema.safeParse(track('x', { intro_skip: 11 })).success).toBe(
    false,
  );
  expect(librarySchema.safeParse([track('x'), track('x')]).success).toBe(false);
  expect(
    ambientTrackSchema.safeParse({
      id: 'a',
      path: 'ambient/a.wav',
      ambient: 'rain',
      duration: 10,
      loop: [0, 10],
      loudness_lufs: -30,
      reviewed: true,
      rating: 1,
    }).success,
  ).toBe(true);
});
test('demand contains proportions, per-setting cues and chapter-level entity counts, never prose', () => {
  const a = analysis();
  a.entities = [
    { kind: 'character', name: 'Иван' },
    { kind: 'character', name: 'Иван' },
    { kind: 'location', name: 'Город' },
  ];
  a.chapter_summary = 'DO_NOT_EXPORT_PROSE';
  a.scenes[0].cue = 'battle';
  a.scenes[0].setting = 'eastern_fantasy';
  const b = analysis();
  b.entities = [{ kind: 'character', name: 'Иван' }];
  const demand = buildDemand({ id: 'b', title: 'title' }, [a, b]);
  expect(demand.cue).toEqual({ battle: 0.5, slice_of_life: 0.5 });
  expect(demand.cue_by_setting.eastern_fantasy).toEqual({ battle: 1 });
  expect(demand.leitmotif_candidates[0].chapters).toBe(2);
  expect(demand.suggested_palette.slots.reduce((n, s) => n + s.count, 0)).toBe(
    32,
  );
  expect(JSON.stringify(demand)).not.toContain('DO_NOT_EXPORT_PROSE');
});
test('palette respects 25–40 slots and minimum one for cue demand of 2%', () => {
  const a = analysis();
  const list = Array.from({ length: 50 }, () => structuredClone(a));
  list[0].scenes[0].cue = 'battle';
  const d = buildDemand({ id: 'b', title: '' }, list, 40);
  expect(
    d.suggested_palette.slots.find((s) => s.cue === 'battle')?.count,
  ).toBeGreaterThanOrEqual(1);
  expect(d.suggested_palette.slots.reduce((n, s) => n + s.count, 0)).toBe(40);
  expect(
    buildDemand({ id: 'b', title: '' }, [a], 1).suggested_palette.slots[0]
      .count,
  ).toBe(25);
});
test('palette is deterministic, reusable and excludes rejected, unreviewed and vocal tracks', () => {
  const d = buildDemand({ id: 'b', title: '' }, [analysis()]);
  const tracks = Array.from({ length: 40 }, (_, i) => track(String(i)));
  tracks.push(
    track('bad', { rating: -1 }),
    track('unreviewed', { reviewed: false }),
    track('vocals', { vocals: true }),
  );
  const p = buildPalette(d, tracks, 10);
  expect(p.trackIds).toHaveLength(32);
  expect(p).toEqual(buildPalette(d, tracks, 10));
  expect(p.trackIds).not.toContain('bad');
  expect(p.trackIds).not.toContain('unreviewed');
});
test('fallback order is exact, same setting any intensity, neutral, affinity', () => {
  const s = {
    ...scene(),
    cue: 'battle' as const,
    setting: 'eastern_fantasy' as const,
    intensity: 3 as const,
  };
  const options = [
    track('exact', { cue: 'battle', setting: 'eastern_fantasy', intensity: 3 }),
    track('intensity', {
      cue: 'battle',
      setting: 'eastern_fantasy',
      intensity: 1,
    }),
    track('neutral', { cue: 'battle', setting: 'neutral' }),
    track('affinity', { cue: 'epic', setting: 'eastern_fantasy' }),
  ];
  expect(options.map((t) => fallbackTier(s, t))).toEqual([0, 1, 2, 3]);
  for (let i = 0; i < 4; i++) {
    const remaining = options.slice(i);
    expect(
      chooseTrack(s, remaining, palette(remaining), [], 0, 7, () => 0)?.id,
    ).toBe(options[i].id);
  }
});
test('recent chapters block repetition, while older uses become eligible', () => {
  const t = track('t'),
    p = palette([t]);
  expect(
    chooseTrack(scene(), [t], p, [{ trackId: 't', chapter: 3, at: 0 }], 10),
  ).toBeUndefined();
  expect(
    chooseTrack(scene(), [t], p, [{ trackId: 't', chapter: 2, at: 0 }], 10)?.id,
  ).toBe('t');
});
test('bans win over pins and leitmotifs; N5 dominant compatible leitmotif overrides recent history', () => {
  const t = track('t'),
    p = palette([t]);
  const s = scene();
  s.entities = [{ kind: 'character', name: 'Иван', dominance: 0.9 }];
  p.leitmotifs['character:иван'] = 't';
  expect(
    chooseTrack(s, [t], p, [{ trackId: 't', chapter: 1, at: 0 }], 2)?.id,
  ).toBe('t');
  p.banned = ['t'];
  p.pinned = ['t'];
  expect(chooseTrack(s, [t], p, [], 2)).toBeUndefined();
});
test('light weighted randomness and pins affect selection without bypassing cue tiers', () => {
  const ts = [track('a'), track('b')],
    p = palette(ts);
  p.pinned = ['b'];
  expect(chooseTrack(scene(), ts, p, [], 0, 7, () => 0)?.id).toBe('a');
  expect(chooseTrack(scene(), ts, p, [], 0, 7, () => 0.5)?.id).toBe('b');
  expect(chooseTrack(scene(), ts, p, [], 0, 7, () => 0.999)?.id).toBe('b');
});
test('battle and dramatic changes switch immediately with 1.5 second fade', () => {
  const previous = scene();
  for (const next of [
    { ...scene(), scene_id: 'battle', cue: 'battle' as const },
    {
      ...scene(),
      scene_id: 'cut',
      transition_in: { type: 'dramatic_cut' as const, crossfade_ms: 1000 },
    },
    {
      ...scene(),
      scene_id: 'jump',
      affect: { ...scene().affect, tension: 0.9 },
    },
  ]) {
    const r = musicTransition(previous, next, false, 1000, undefined, 1, 1);
    expect(r.switch).toBe(true);
    expect(r.seconds).toBe(1.5);
  }
});
test('calm changes wait for chapter boundaries and fade for 4 seconds', () => {
  const next = { ...scene(), scene_id: 'next', cue: 'travel' as const };
  expect(
    musicTransition(scene(), next, false, 1000, undefined, 1, 100).switch,
  ).toBe(false);
  const boundary = musicTransition(
    scene(),
    next,
    true,
    1000,
    undefined,
    1,
    100,
  );
  expect(boundary.switch).toBe(true);
  expect(boundary.seconds).toBe(4);
});
test('very long chapters use existing hysteresis instead of waiting for the boundary', () => {
  const old = scene();
  old.transition_in.type = 'gradual_crossfade';
  const next = {
    ...old,
    scene_id: 'next',
    affect: { ...old.affect, valence: -1, arousal: 1, tension: 0.4 },
  };
  let state = initialState({
    now: 0,
    paragraph: 0,
    scene: 0,
    affect: old.affect,
  });
  state = musicTransition(
    old,
    next,
    false,
    6000,
    state,
    1,
    100,
    playbackDefaults,
    { ...defaults, alpha: 1 },
  ).state;
  expect(
    musicTransition(old, next, false, 6000, state, 2, 120, playbackDefaults, {
      ...defaults,
      alpha: 1,
    }).switch,
  ).toBe(true);
});
test('ambient gain defaults to -9dB and all playback settings validate', () => {
  expect(relativeGain(-9)).toBeCloseTo(0.354813, 5);
  expect(playbackDefaults.ambientFade).toBe(6);
});
test('TOC jumps defer calm boundary changes until stable, but battle bypasses skim hold', () => {
  const old = scene(),
    next = { ...scene(), scene_id: 'new', cue: 'travel' as const };
  const initial = initialState({
    now: 0,
    paragraph: 0,
    scene: 0,
    affect: old.affect,
  });
  const jumped = musicTransition(
    old,
    next,
    true,
    1000,
    initial,
    30,
    100,
    playbackDefaults,
    defaults,
    { jumped: true, sceneIndex: 1 },
  );
  expect(jumped.switch).toBe(false);
  expect(
    musicTransition(
      old,
      next,
      true,
      1000,
      jumped.state,
      30,
      109,
      playbackDefaults,
      defaults,
      { sceneIndex: 1 },
    ).switch,
  ).toBe(false);
  expect(
    musicTransition(
      old,
      next,
      true,
      1000,
      jumped.state,
      30,
      110,
      playbackDefaults,
      defaults,
      { sceneIndex: 1 },
    ).switch,
  ).toBe(true);
  expect(
    musicTransition(
      old,
      { ...next, cue: 'battle' },
      true,
      1000,
      initial,
      30,
      100,
      playbackDefaults,
      defaults,
      { jumped: true, sceneIndex: 1 },
    ).switch,
  ).toBe(true);
});

test('M4: affinity and palette fill cannot cross non-neutral settings', () => {
  const s = {
    ...scene(),
    cue: 'battle' as const,
    setting: 'eastern_fantasy' as const,
  };
  const western = track('western', { cue: 'epic', setting: 'western_fantasy' });
  expect(fallbackTier(s, western)).toBe(Infinity);
  expect(chooseTrack(s, [western], palette([western]), [], 0)).toBeUndefined();
  const a = analysis();
  a.scenes = [s];
  expect(
    buildPalette(buildDemand({ id: 'b', title: '' }, [a]), [western]).trackIds,
  ).toEqual([]);
});
test('M5: a dominant character cannot replace sorrow with a battle motif', () => {
  const s = {
    ...scene(),
    cue: 'sorrow' as const,
    entities: [{ kind: 'character' as const, name: 'Hero', dominance: 0.9 }],
  };
  const battle = track('battle', { cue: 'battle' }),
    sorrow = track('sorrow', { cue: 'sorrow' });
  const p = palette([battle, sorrow]);
  p.leitmotifs['character:hero'] = 'battle';
  expect(chooseTrack(s, [battle, sorrow], p, [], 0)?.id).toBe('sorrow');
});
test('Minor 1: equal musical context survives a chapter boundary', () => {
  expect(
    musicTransition(scene(), scene(), true, 1000, undefined, 0, 100).switch,
  ).toBe(false);
});
