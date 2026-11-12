import 'fake-indexeddb/auto';
import { DOMParser } from 'linkedom';
import { describe, expect, test } from 'vitest';
import { textBlocks } from '../core/text';
import {
  albumChapters,
  albumLibrarySchema,
  engineTrack,
  mapParagraphIndex,
  matchChapters,
  ostMapSchema,
  planTransition,
  sceneAt,
  skipCandidate,
  summarize,
  type AlbumTrack,
} from './ost';
import { parseAlbum } from './ostAlbum';

// Shape of a real chapter: one heading, then plain paragraphs and one nested block.
const chapterXhtml = (paras: number) =>
  `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body><h2>Глава 1. Диск</h2>${Array.from(
    { length: paras },
    (_, i) =>
      i === 3
        ? `<div class="quote"><p>Цитата ${i}</p></div>`
        : `<p>Абзац ${i}</p>`,
  ).join('')}<p>   </p></body></html>`;
const blocksOf = (xhtml: string) => {
  const doc = new DOMParser().parseFromString(
    xhtml,
    'text/xml',
  ) as unknown as Document;
  return textBlocks(doc.querySelector('body')!);
};
const track = (id: string, extra: Partial<AlbumTrack> = {}): AlbumTrack =>
  albumLibrarySchema.parse([
    {
      id,
      title: `Трек ${id}`,
      file: `tracks/${id}.ogg`,
      cue: 'comedy',
      duration: 60,
      loop: true,
      loop_start: 0,
      loop_end: 60,
      intro_skip: 0,
      ...extra,
    },
  ])[0];
const map = ostMapSchema.parse({
  format: 'soundreader-ost-map/1',
  book: 'Пассивки',
  unit: 'paragraph index within chapter (0-based)',
  chapters: [
    {
      ch: 1,
      file: 'EPUB/chap_0001.xhtml',
      paras: 122,
      scenes: [
        { p: 0, p_end: 33, cue: 'mystery', track: 'a', crossfade_ms: 2000 },
        { p: 34, p_end: 103, cue: 'awe', track: 'b', crossfade_ms: 3500 },
        {
          p: 104,
          p_end: 121,
          cue: 'comedy',
          track: 'c',
          stinger: 's1',
          crossfade_ms: 3500,
        },
      ],
    },
    {
      ch: 2,
      file: 'EPUB/chap_0002.xhtml',
      paras: 118,
      scenes: [{ p: 0, p_end: 117, cue: 'comedy', track: 'missing' }],
    },
  ],
});

describe('paragraph unit', () => {
  test('counts leaf <p> blocks only, like the map (heading excluded)', () => {
    const blocks = blocksOf(chapterXhtml(122));
    // The reader sees heading + 122 paragraphs; the map counts 122.
    expect(blocks).toHaveLength(123);
    expect(blocks.filter((b) => b.localName === 'p')).toHaveLength(122);
    expect(mapParagraphIndex(blocks, 0)).toBe(0); // heading → first scene
    expect(mapParagraphIndex(blocks, 1)).toBe(0);
    expect(mapParagraphIndex(blocks, 35)).toBe(34);
    expect(mapParagraphIndex(blocks, 105)).toBe(104);
    expect(mapParagraphIndex(blocks, 122)).toBe(121);
  });
});

describe('chapter matching', () => {
  const spine = [
    { href: 'OEBPS/cover.xhtml', paragraphs: 0 },
    { href: 'OEBPS/Text/chap_0001.xhtml', paragraphs: 123 },
    { href: 'OEBPS/Text/chap_0002.xhtml', paragraphs: 119 },
  ];
  test('matches map files to spine hrefs regardless of path prefix', () => {
    const { chapters, by } = matchChapters(map, spine);
    expect(by).toBe('file');
    expect(chapters.get(1)?.ch).toBe(1);
    expect(chapters.get(2)?.ch).toBe(2);
    expect(chapters.has(0)).toBe(false);
  });
  test('falls back to ch order over text sections', () => {
    const renamed = spine.map((s, i) => ({ ...s, href: `x/s${i}.html` }));
    const { chapters, by } = matchChapters(map, renamed);
    expect(by).toBe('order');
    expect(chapters.get(1)?.ch).toBe(1);
    expect(chapters.get(2)?.ch).toBe(2);
  });
  test('applies the album only to its book', () => {
    const renamed = spine.map((s, i) => ({ ...s, href: `x/s${i}.html` }));
    expect(albumChapters(map, { title: 'Другая книга' }, renamed)).toBe(
      undefined,
    );
    expect(albumChapters(map, { title: 'ПАССИВКИ' }, renamed)?.size).toBe(2);
    expect(albumChapters(map, { title: 'Другая' }, spine)?.size).toBe(2);
  });
});

describe('scene resolution', () => {
  const chapter = map.chapters[0];
  test.each([
    [0, 0],
    [33, 0],
    [34, 1],
    [103, 1],
    [104, 2],
    [121, 2],
    [500, 2],
  ])('paragraph %i → scene %i', (paragraph, scene) =>
    expect(sceneAt(chapter, paragraph)).toBe(scene),
  );
});

test('tolerates a generated map whose last range overflows the chapter', () => {
  // Real map, chapter 248: 66 paragraphs but scenes [0-59] [60-99] [100-65].
  const odd = ostMapSchema.parse({
    format: 'soundreader-ost-map/1',
    chapters: [
      {
        ch: 248,
        file: 'c.xhtml',
        paras: 66,
        scenes: [
          { p: 0, p_end: 59, cue: 'awe', track: 'a' },
          { p: 60, p_end: 99, cue: 'awe', track: 'b' },
          { p: 100, p_end: 65, cue: 'awe', track: 'c' },
        ],
      },
    ],
  });
  expect(sceneAt(odd.chapters[0], 65)).toBe(1);
  expect(summarize([], odd).broken).toBe(1);
});

describe('transition plan', () => {
  const tracks = new Map(
    ['a', 'b', 'c', 's1'].map((id) => [
      id,
      track(id, id === 's1' ? { cue: 'stinger', loop: false } : {}),
    ]),
  );
  const [first, second, third] = map.chapters[0].scenes;
  test('first track starts quickly without a stinger', () => {
    expect(planTransition(undefined, third, tracks, { first: true })).toEqual({
      kind: 'switch',
      track: tracks.get('c'),
      stinger: undefined,
      seconds: 1,
    });
  });
  test('scene change crossfades with the map duration', () => {
    expect(planTransition('a', second, tracks)).toMatchObject({
      kind: 'switch',
      seconds: 3.5,
      stinger: undefined,
    });
  });
  test('stinger plays once over the transition, not after a jump', () => {
    expect(planTransition('b', third, tracks)).toMatchObject({
      stinger: { id: 's1' },
    });
    expect(planTransition('b', third, tracks, { jumped: true })).toMatchObject({
      stinger: undefined,
    });
  });
  test('same track continues', () => {
    expect(planTransition('a', first, tracks)).toEqual({
      kind: 'keep',
      reason: 'same-track',
    });
  });
  test('missing track keeps the current one or falls back, never silence', () => {
    const missing = map.chapters[1].scenes[0];
    expect(planTransition('c', missing, tracks)).toEqual({
      kind: 'keep',
      reason: 'missing-track',
    });
    expect(planTransition(undefined, missing, tracks)).toEqual({
      kind: 'fallback',
    });
  });
  test('engine contract honours loop points and intro skip', () => {
    expect(
      engineTrack(track('x', { loop_start: 2, loop_end: 50, intro_skip: 1 })),
    ).toMatchObject({ path: 'tracks/x.ogg', loop: [2, 50], intro_skip: 1 });
    expect(engineTrack(track('y', { loop: false, loop_end: null })).loop).toBe(
      null,
    );
  });
  test('skip cycles through loops with the same cue', () => {
    const list = [
      track('a'),
      track('b', { cue: 'awe' }),
      track('c'),
      track('s', { cue: 'stinger' }),
    ];
    expect(skipCandidate(list, 'comedy', 'a')?.id).toBe('c');
    expect(skipCandidate(list, 'comedy', 'c')?.id).toBe('a');
  });
});

describe('album import parsing', () => {
  const library = [
    track('a'),
    track('b'),
    track('s1', { cue: 'stinger', loop: false, loop_end: null }),
    track('later'),
  ];
  const files = (prefix: string, omit: string[] = []) =>
    new Map<string, Blob>([
      [`${prefix}library.json`, new Blob([JSON.stringify(library)])],
      [`${prefix}chapters.json`, new Blob([JSON.stringify(map)])],
      [`${prefix}player.html`, new Blob(['<html>'])],
      ...library
        .filter((t) => !omit.includes(t.id))
        .map((t) => [`${prefix}${t.file}`, new Blob(['ogg'])] as const),
    ]);
  test('folder import resolves tracks under the album root', async () => {
    const parsed = await parseAlbum(files('ost-album/', ['later']));
    expect(parsed.tracks.map((t) => t.id)).toEqual(['a', 'b', 's1']);
    expect(parsed.sources.get('tracks/a.ogg')).toBe('ost-album/tracks/a.ogg');
    expect(parsed.summary).toEqual({
      tracks: 2,
      stingers: 1,
      chapters: 2,
      scenes: 4,
      missing: ['c', 'missing'],
      broken: 0,
    });
  });
  test('loose files from a phone picker match by basename', async () => {
    const flat = new Map(
      [...files('')].map(([p, b]) => [p.split('/').at(-1)!, b]),
    );
    const parsed = await parseAlbum(flat);
    expect(parsed.sources.get('tracks/b.ogg')).toBe('b.ogg');
  });
  test('rejects a map in another format', async () => {
    const entries = files('');
    entries.set(
      'chapters.json',
      new Blob([JSON.stringify({ ...map, format: 'other/1' })]),
    );
    await expect(parseAlbum(entries)).rejects.toThrow('soundreader-ost-map/1');
  });
  test('summary counts every scene and missing reference', () => {
    expect(summarize([track('a')], map).missing).toEqual([
      'b',
      'c',
      'missing',
      's1',
    ]);
  });
});
