import type { Scene } from '../analysis/schema';
import { eligible, entityKey, type Cue, type LibraryTrack } from './contract';
import type { Demand } from './demand';
/** Ordered musical neighbours; setting compatibility is required in every tier. */
export const affinity: Record<Cue, Cue[]> = {
  slice_of_life: ['travel', 'comedy', 'romance'],
  comedy: ['slice_of_life', 'travel', 'romance'],
  mystery: ['tension', 'awe', 'dread'],
  tension: ['mystery', 'dread', 'battle'],
  battle: ['epic', 'tension', 'triumph'],
  epic: ['battle', 'triumph', 'awe'],
  sorrow: ['aftermath', 'dread', 'romance'],
  romance: ['slice_of_life', 'sorrow', 'awe'],
  awe: ['epic', 'mystery', 'travel'],
  dread: ['tension', 'mystery', 'sorrow'],
  triumph: ['epic', 'battle', 'slice_of_life'],
  aftermath: ['sorrow', 'slice_of_life', 'travel'],
  travel: ['slice_of_life', 'awe', 'mystery'],
};
export interface Palette {
  bookId: string;
  trackIds: string[];
  pinned: string[];
  banned: string[];
  leitmotifs: Record<string, string>;
  createdAt: number;
}
export interface Played {
  trackId: string;
  chapter: number;
  at: number;
}
export function fallbackTier(
  scene: Pick<Scene, 'cue' | 'setting' | 'intensity'>,
  track: LibraryTrack,
) {
  if (track.setting !== scene.setting && track.setting !== 'neutral')
    return Infinity;
  if (
    track.cue === scene.cue &&
    track.setting === scene.setting &&
    track.intensity === scene.intensity
  )
    return 0;
  if (track.cue === scene.cue && track.setting === scene.setting) return 1;
  if (track.cue === scene.cue && track.setting === 'neutral') return 2;
  const neighbor = affinity[scene.cue].indexOf(track.cue);
  return neighbor >= 0
    ? 3 + neighbor + (track.setting === scene.setting ? 0 : 3)
    : Infinity;
}
export function buildPalette(
  demand: Demand,
  library: LibraryTrack[],
  now = Date.now(),
): Palette {
  const tracks = library.filter((t) => eligible(t) && !t.vocals);
  const ids: string[] = [];
  for (const slot of demand.suggested_palette.slots) {
    const ranked = tracks
      .filter((t) => !ids.includes(t.id))
      .sort(
        (a, b) =>
          fallbackTier(slot, a) - fallbackTier(slot, b) ||
          Number(b.setting === slot.setting) -
            Number(a.setting === slot.setting) ||
          b.rating - a.rating ||
          a.id.localeCompare(b.id),
      );
    ids.push(
      ...ranked
        .filter((t) => Number.isFinite(fallbackTier(slot, t)))
        .slice(0, slot.count)
        .map((t) => t.id),
    );
  }
  const target = Math.min(
    40,
    Math.max(
      25,
      demand.suggested_palette.slots.reduce((n, s) => n + s.count, 0),
    ),
  );
  for (const t of tracks.sort(
    (a, b) => b.rating - a.rating || a.id.localeCompare(b.id),
  )) {
    if (ids.length >= target) break;
    if (
      !ids.includes(t.id) &&
      demand.suggested_palette.slots.some((slot) =>
        Number.isFinite(fallbackTier(slot, t)),
      )
    )
      ids.push(t.id);
  }
  return {
    bookId: demand.bookId,
    trackIds: ids,
    pinned: [],
    banned: [],
    leitmotifs: {},
    createdAt: now,
  };
}
export function chooseTrack(
  scene: Scene,
  library: LibraryTrack[],
  palette: Palette,
  history: Played[],
  chapter: number,
  noRepeat = 7,
  random = Math.random,
): LibraryTrack | undefined {
  const valid = library.filter(
    (t) => eligible(t) && !t.vocals && !palette.banned.includes(t.id),
  );
  const dominant = [...scene.entities]
    .filter((e) => e.dominance >= 0.5)
    .sort((a, b) => b.dominance - a.dominance)
    .find((e) => palette.leitmotifs[entityKey(e)]);
  if (dominant) {
    const motif = valid.find(
      (t) => t.id === palette.leitmotifs[entityKey(dominant)],
    );
    if (
      motif &&
      Number.isFinite(fallbackTier(scene, motif)) &&
      !history.some(
        (h) =>
          h.trackId === motif.id &&
          chapter - h.chapter >= 0 &&
          chapter - h.chapter <= noRepeat,
      )
    )
      return motif;
  }
  const recent = new Set(
    history
      .filter(
        (h) => chapter - h.chapter >= 0 && chapter - h.chapter <= noRepeat,
      )
      .map((h) => h.trackId),
  );
  const candidates = valid.filter(
    (t) =>
      (palette.trackIds.includes(t.id) || palette.pinned.includes(t.id)) &&
      !recent.has(t.id),
  );
  if (!candidates.length) return undefined;
  const best = Math.min(...candidates.map((t) => fallbackTier(scene, t)));
  if (!Number.isFinite(best)) return undefined;
  const tier = candidates.filter((t) => fallbackTier(scene, t) === best);
  const weights = tier.map(
    (t) =>
      (palette.pinned.includes(t.id) ? 2 : 1) *
      (t.rating === 1 ? 1.2 : 1) *
      (t.setting === scene.setting ? 1.1 : 1),
  );
  let cursor =
    Math.max(0, Math.min(0.999999, random())) *
    weights.reduce((a, b) => a + b, 0);
  for (const [i, t] of tier.entries()) {
    cursor -= weights[i];
    if (cursor < 0) return t;
  }
  return tier[tier.length - 1];
}
