import { z } from 'zod';
import type { LibraryTrack } from './contract';
/** One track of a user OST album (`library.json`); unknown fields are kept but ignored. */
export const albumTrackSchema = z
  .object({
    id: z.string().min(1).max(100),
    title: z.string().max(300),
    file: z
      .string()
      .min(1)
      .refine(
        (p) =>
          !p.startsWith('/') &&
          !p.includes('\\') &&
          !p.includes(':') &&
          !p.split('/').some((x) => !x || x === '..' || x === '.') &&
          !/%2e|%2f|%5c/i.test(p),
        'Путь должен вести к файлу внутри альбома.',
      ),
    cue: z.string().max(40),
    intensity: z.number().optional(),
    duration: z.number().positive(),
    loop: z.boolean().default(true),
    loop_start: z.number().nonnegative().default(0),
    loop_end: z.number().positive().nullable().default(null),
    intro_skip: z.number().nonnegative().default(0),
    approved: z.boolean().default(true),
  })
  .loose();
export const albumLibrarySchema = z
  .array(albumTrackSchema)
  .min(1)
  .max(5000)
  .refine(
    (tracks) => new Set(tracks.map((t) => t.id)).size === tracks.length,
    'Повторяющиеся идентификаторы треков.',
  );
const id = z.string().min(1).max(100);
// Generated maps may contain a few inverted or overflowing ranges: they are
// tolerated by sceneAt and counted in the import summary rather than rejected.
export const mapSceneSchema = z.object({
  p: z.number().int().nonnegative(),
  p_end: z.number().int().nonnegative(),
  cue: z.string().max(40),
  i: z.number().optional(),
  role: z.array(z.string()).default([]),
  track: id,
  ambient: id.nullable().default(null),
  stinger: id.nullable().default(null),
  crossfade_ms: z.number().min(0).max(30000).default(2500),
});

export const mapChapterSchema = z.object({
  ch: z.number().int().positive(),
  file: z.string().max(500),
  paras: z.number().int().nonnegative(),
  era: z.string().nullable().optional(),
  scenes: z.array(mapSceneSchema).min(1),
});
export const ostMapSchema = z.object({
  format: z.literal('soundreader-ost-map/1'),
  book: z.string().max(300).optional(),
  unit: z.string().optional(),
  chapters: z.array(mapChapterSchema).min(1).max(20000),
});
export type AlbumTrack = z.infer<typeof albumTrackSchema>;
export type MapScene = z.infer<typeof mapSceneSchema>;
export type MapChapter = z.infer<typeof mapChapterSchema>;
export type OstMap = z.infer<typeof ostMapSchema>;
export interface AlbumSummary {
  tracks: number;
  stingers: number;
  chapters: number;
  scenes: number;
  /** Track/stinger/ambient ids referenced by the map but absent from the album. */
  missing: string[];
  /** Scenes whose range is inverted or starts past the chapter's paragraphs. */
  broken: number;
}
export function summarize(tracks: AlbumTrack[], map: OstMap): AlbumSummary {
  const ids = new Set(tracks.map((t) => t.id));
  const missing = new Set<string>();
  let scenes = 0;
  let broken = 0;
  for (const chapter of map.chapters)
    for (const scene of chapter.scenes) {
      scenes++;
      if (scene.p > scene.p_end || scene.p >= Math.max(1, chapter.paras))
        broken++;
      for (const ref of [scene.track, scene.stinger, scene.ambient])
        if (ref && !ids.has(ref)) missing.add(ref);
    }
  return {
    tracks: tracks.filter((t) => t.cue !== 'stinger').length,
    stingers: tracks.filter((t) => t.cue === 'stinger').length,
    chapters: map.chapters.length,
    scenes,
    missing: [...missing].sort(),
    broken,
  };
}
/**
 * The map counts paragraphs as leaf `<p>` text blocks of the chapter body, so
 * headings are excluded (Passivki chapter 1: 122 `<p>` + one `<h2>`). Given the
 * reader's leaf blocks and the block at the reading position, return the map index.
 */
export function mapParagraphIndex(blocks: Element[], blockIndex: number) {
  let index = 0;
  for (let i = 0; i < Math.min(blockIndex, blocks.length); i++)
    if (isParagraph(blocks[i])) index++;
  return index;
}
const isParagraph = (el: Element) => el.localName.split(':').pop() === 'p';
const hrefKey = (href: string) => {
  let path = href.split('#')[0].replace(/\\/g, '/');
  try {
    path = decodeURIComponent(path);
  } catch {
    /* keep raw */
  }
  return path.replace(/^\.?\//, '').toLowerCase();
};
/**
 * Map spine indices to map chapters. A map `file` matches a spine href by its
 * file name (robust to `EPUB/` vs `OEBPS/Text/` prefixes), or by path suffix
 * when that name repeats in several folders. When
 * most chapters do not match by file, fall back to `ch` order (ch 1 = first spine item
 * that has text paragraphs).
 */
export function matchChapters(
  map: OstMap,
  spine: { href: string; paragraphs: number }[],
): { chapters: Map<number, MapChapter>; by: 'file' | 'order' } {
  const result = new Map<number, MapChapter>();
  const byName = new Map<string, number[]>();
  spine.forEach((s, i) => {
    const name = hrefKey(s.href).split('/').at(-1)!;
    byName.set(name, [...(byName.get(name) ?? []), i]);
  });
  for (const chapter of map.chapters) {
    const key = hrefKey(chapter.file);
    const candidates = byName.get(key.split('/').at(-1)!) ?? [];
    // A unique file name is enough; otherwise one path must end with the other.
    const found =
      candidates.length === 1
        ? candidates[0]
        : candidates.find((i) => {
            const href = hrefKey(spine[i].href);
            return (
              href === key ||
              href.endsWith(`/${key}`) ||
              key.endsWith(`/${href}`)
            );
          });
    if (found !== undefined && !result.has(found)) result.set(found, chapter);
  }
  if (
    result.size &&
    result.size * 2 >= Math.min(map.chapters.length, spine.length)
  )
    return { chapters: result, by: 'file' };
  result.clear();
  const text = spine
    .map((s, i) => (s.paragraphs ? i : -1))
    .filter((i) => i >= 0);
  for (const chapter of map.chapters) {
    const index = text[chapter.ch - 1];
    if (index !== undefined) result.set(index, chapter);
  }
  return { chapters: result, by: 'order' };
}
const titleKey = (title: string) =>
  title
    .normalize('NFC')
    .toLocaleLowerCase('ru')
    .replace(/[^\p{L}\p{N}]+/gu, '');
/** Chapters of the open book that follow the map, or undefined when the album is for another book. */
export function albumChapters(
  map: OstMap,
  book: { title: string },
  spine: { href: string; paragraphs: number }[],
) {
  const matched = matchChapters(map, spine);
  const sameTitle = !!map.book && titleKey(map.book) === titleKey(book.title);
  return matched.by === 'file' || (sameTitle && matched.chapters.size)
    ? matched.chapters
    : undefined;
}
/** The scene whose [p, p_end] contains the paragraph; clamps outside the covered range. */
export function sceneAt(chapter: MapChapter, paragraph: number) {
  const index = chapter.scenes.findIndex(
    (s) => paragraph >= s.p && paragraph <= s.p_end,
  );
  if (index >= 0) return index;
  // Gaps or a reader paragraph past the map: use the last scene that started before it.
  let last = 0;
  chapter.scenes.forEach((s, i) => {
    if (s.p <= paragraph) last = i;
  });
  return last;
}
export type TransitionPlan =
  | { kind: 'keep'; reason: 'same-track' | 'missing-track' }
  | { kind: 'fallback' }
  | {
      kind: 'switch';
      track: AlbumTrack;
      stinger?: AlbumTrack;
      seconds: number;
    };
/**
 * What to do when the reading position enters `scene`. Never silence: a missing
 * track keeps the current one, or asks the matcher when nothing plays yet.
 */
export function planTransition(
  playing: string | undefined,
  scene: MapScene,
  tracks: Map<string, AlbumTrack>,
  options: { jumped?: boolean; first?: boolean } = {},
): TransitionPlan {
  const track = tracks.get(scene.track);
  if (!track)
    return playing
      ? { kind: 'keep', reason: 'missing-track' }
      : { kind: 'fallback' };
  if (track.id === playing) return { kind: 'keep', reason: 'same-track' };
  const stinger =
    scene.stinger && !options.jumped && !options.first
      ? tracks.get(scene.stinger)
      : undefined;
  return {
    kind: 'switch',
    track,
    stinger,
    seconds: options.first ? 1 : Math.max(0.1, scene.crossfade_ms / 1000),
  };
}
/** Adapt an album track to the engine contract; loudness is pre-mastered in the album. */
export function engineTrack(track: AlbumTrack): LibraryTrack {
  const end = Math.min(track.loop_end ?? track.duration, track.duration);
  return {
    id: track.id,
    path: track.file,
    title: track.title,
    album: 'OST',
    artist: '',
    source: 'user-supplied',
    license: 'user',
    attribution: null,
    cue: 'slice_of_life',
    intensity: 1,
    setting: 'neutral',
    bpm: 0,
    vocals: false,
    mode: '',
    loudness_lufs: -21,
    duration: track.duration,
    loop: track.loop && track.loop_start < end ? [track.loop_start, end] : null,
    intro_skip: track.intro_skip < track.duration ? track.intro_skip : 0,
    rating: 1,
    reviewed: true,
    tag_confidence: 1,
    tag_sources: [],
  };
}
/** "Next track" for the reader skip button: another loop with the same cue, in album order. */
export function skipCandidate(
  tracks: AlbumTrack[],
  cue: string,
  current: string | undefined,
) {
  const loops = tracks.filter(
    (t) => t.cue !== 'stinger' && t.cue !== 'ambient',
  );
  const same = loops.filter((t) => t.cue === cue);
  const pool = same.length > 1 ? same : loops;
  const index = pool.findIndex((t) => t.id === current);
  return pool[(index + 1) % pool.length];
}
export const cueLabels: Record<string, string> = {
  slice_of_life: 'повседневность',
  comedy: 'комедия',
  mystery: 'тайна',
  tension: 'напряжение',
  dread: 'жуть',
  battle: 'битва',
  awe: 'величие',
  epic: 'эпик',
  triumph: 'триумф',
  sorrow: 'печаль',
  aftermath: 'после бури',
  travel: 'путь',
  romance: 'романтика',
};
