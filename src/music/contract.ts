import { z } from 'zod';
export const cues = [
  'slice_of_life',
  'comedy',
  'mystery',
  'tension',
  'battle',
  'epic',
  'sorrow',
  'romance',
  'awe',
  'dread',
  'triumph',
  'aftermath',
  'travel',
] as const;
export const settings = [
  'eastern_fantasy',
  'western_fantasy',
  'modern',
  'scifi',
  'neutral',
] as const;
export const ambients = [
  'rain',
  'storm',
  'wind',
  'forest',
  'river',
  'sea',
  'cave',
  'night_insects',
  'campfire',
  'tavern',
  'crowd',
  'city',
  'market',
  'temple',
  'battlefield_distant',
  'none',
] as const;
export const cueSchema = z.enum(cues),
  settingSchema = z.enum(settings),
  ambientSchema = z.enum(ambients),
  intensitySchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type Cue = z.infer<typeof cueSchema>;
export type Setting = z.infer<typeof settingSchema>;
export type Ambient = z.infer<typeof ambientSchema>;
export const entitySchema = z.object({
  kind: z.enum(['character', 'location']),
  name: z.string().min(1).max(120),
});
const relativePath = z
  .string()
  .min(1)
  .refine(
    (p) =>
      !p.startsWith('/') &&
      !p.includes('\\') &&
      !p.includes(':') &&
      !p.split('/').some((x) => !x || x === '..' || x === '.') &&
      !/%2e|%2f|%5c/i.test(p),
    'Путь должен вести к файлу внутри библиотеки.',
  );
const common = {
  id: z.string().min(1).max(100),
  path: relativePath,
  loudness_lufs: z.number().min(-100).max(10),
  duration: z.number().positive(),
  loop: z.array(z.number().nonnegative()).length(2).nullable(),
  rating: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  reviewed: z.boolean(),
};
export const trackSchema = z
  .object({
    ...common,
    title: z.string(),
    album: z.string(),
    artist: z.string(),
    source: z.string(),
    license: z.string(),
    attribution: z.string().nullable(),
    cue: cueSchema,
    intensity: intensitySchema,
    setting: settingSchema,
    bpm: z.number().nonnegative(),
    vocals: z.boolean(),
    mode: z.string(),
    intro_skip: z.number().nonnegative(),
    tag_confidence: z.number().min(0).max(1),
    tag_sources: z.array(z.string()),
  })
  .refine(
    (t) =>
      t.intro_skip < t.duration &&
      (!t.loop || (t.loop[0] < t.loop[1] && t.loop[1] <= t.duration)),
    'Некорректные точки повтора или вступления.',
  );
export const ambientTrackSchema = z
  .object({ ...common, ambient: ambientSchema })
  .refine(
    (t) => !t.loop || (t.loop[0] < t.loop[1] && t.loop[1] <= t.duration),
    'Некорректные точки повтора.',
  );
const unique = <T extends { id: string }>(tracks: T[]) =>
  new Set(tracks.map((t) => t.id)).size === tracks.length;
export const librarySchema = z
  .array(trackSchema)
  .max(10000)
  .refine(unique, 'Повторяющиеся идентификаторы треков.');
export const ambientLibrarySchema = z
  .array(ambientTrackSchema)
  .max(10000)
  .refine(unique, 'Повторяющиеся идентификаторы окружения.');
export type LibraryTrack = z.infer<typeof trackSchema>;
export type AmbientTrack = z.infer<typeof ambientTrackSchema>;
export const eligible = (track: { reviewed: boolean; rating: number }) =>
  track.reviewed && track.rating >= 0;
export type Entity = z.infer<typeof entitySchema>;
export const entityKey = (entity: Entity) =>
  `${entity.kind}:${entity.name.normalize('NFC').trim().toLocaleLowerCase('ru')}`;
