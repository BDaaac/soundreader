import type { Book } from '../core/model';
import type { Analysis } from '../analysis/schema';
import { entityKey, type Entity, type Cue, type Setting } from './contract';
export interface PaletteSlot {
  cue: Cue;
  setting: Setting;
  intensity: 1 | 2 | 3;
  count: number;
}
export interface Demand {
  bookId: string;
  title: string;
  scenes: number;
  chapters: number;
  cue: Record<string, number>;
  intensity: Record<string, number>;
  setting: Record<string, number>;
  cue_by_setting: Record<string, Record<string, number>>;
  ambient: Record<string, number>;
  leitmotif_candidates: (Entity & { chapters: number })[];
  suggested_palette: { slots: PaletteSlot[] };
}
function histogram(values: (string | number)[]) {
  const result: Record<string, number> = {};
  for (const v of values) result[v] = (result[v] ?? 0) + 1;
  for (const key of Object.keys(result)) result[key] /= values.length;
  return result;
}
export function buildDemand(
  book: Pick<Book, 'id' | 'title'>,
  analyses: Analysis[],
  size = 32,
): Demand {
  const scenes = analyses.flatMap((a) => a.scenes);
  const cue = histogram(scenes.map((s) => s.cue));
  const groups = new Map<string, PaletteSlot & { frequency: number }>();
  for (const s of scenes) {
    const key = JSON.stringify([s.cue, s.setting, s.intensity]);
    const previous = groups.get(key);
    if (previous) previous.frequency++;
    else
      groups.set(key, {
        cue: s.cue,
        setting: s.setting,
        intensity: s.intensity,
        count: 0,
        frequency: 1,
      });
  }
  const slots = [...groups.values()].sort(
    (a, b) => b.frequency - a.frequency || a.cue.localeCompare(b.cue),
  );
  const target = Math.max(25, Math.min(40, Math.round(size)));
  let allocated = 0;
  for (const c of Object.keys(cue).filter((c) => cue[c] >= 0.02)) {
    const slot = slots.find((s) => s.cue === c)!;
    slot.count++;
    allocated++;
  }
  while (allocated < target && slots.length) {
    const best = slots.reduce((a, b) =>
      b.frequency / (b.count + 1) > a.frequency / (a.count + 1) ? b : a,
    );
    best.count++;
    allocated++;
  }
  const entities = new Map<string, Entity & { chapters: number }>();
  for (const a of analyses) {
    const seen = new Set<string>();
    for (const e of a.entities) {
      const key = entityKey(e);
      if (seen.has(key)) continue;
      seen.add(key);
      const old = entities.get(key);
      if (old) old.chapters++;
      else
        entities.set(key, {
          kind: e.kind,
          name: e.name.normalize('NFC').trim(),
          chapters: 1,
        });
    }
  }
  const cue_by_setting: Record<string, Record<string, number>> = {};
  for (const setting of new Set(scenes.map((s) => s.setting)))
    cue_by_setting[setting] = histogram(
      scenes.filter((s) => s.setting === setting).map((s) => s.cue),
    );
  return {
    bookId: book.id,
    title: book.title,
    scenes: scenes.length,
    chapters: analyses.length,
    cue,
    intensity: histogram(scenes.map((s) => s.intensity)),
    setting: histogram(scenes.map((s) => s.setting)),
    cue_by_setting,
    ambient: histogram(scenes.map((s) => s.ambient)),
    leitmotif_candidates: [...entities.values()]
      .filter((e) => e.chapters >= 2)
      .sort(
        (a, b) => b.chapters - a.chapters || a.name.localeCompare(b.name, 'ru'),
      )
      .slice(0, 30),
    suggested_palette: {
      slots: slots
        .filter((s) => s.count)
        .map(({ cue, setting, intensity, count }) => ({
          cue,
          setting,
          intensity,
          count,
        })),
    },
  };
}
