import { z } from 'zod';
import type { Chapter } from '../core/model';
import { words } from '../core/text';
import {
  cueSchema,
  intensitySchema,
  settingSchema,
  ambientSchema,
  entitySchema,
} from '../music/contract';
export const mood = z.enum([
  'serene',
  'melancholic',
  'nostalgic',
  'romantic',
  'whimsical',
  'mysterious',
  'tense',
  'ominous',
  'dread',
  'epic',
  'triumphant',
  'frantic',
  'desolate',
  'ethereal',
  'gritty',
]);
const unit = z.number().min(0).max(1);
const strings = z.array(z.string().max(300)).max(12);
export const sceneSchema = z.object({
  cue: cueSchema,
  intensity: intensitySchema,
  setting: settingSchema,
  ambient: ambientSchema,
  entities: z
    .array(entitySchema.extend({ dominance: z.number().min(0).max(1) }))
    .max(30),
  scene_id: z.string().min(1).max(100),
  start_paragraph: z.number().int().min(0),
  end_paragraph: z.number().int().min(0),
  word_count: z.number().int().positive(),
  affect: z.object({
    primary_mood: mood,
    secondary_mood: z.string().max(100),
    valence: z.number().min(-1).max(1),
    arousal: unit,
    tension: unit,
    pacing: z.enum(['static', 'slow', 'moderate', 'fast', 'breakneck']),
  }),
  narrative_context: z.object({
    setting_archetype: z.string().max(200),
    environment_tags: strings.max(4),
    time_of_day: z.enum(['dawn', 'day', 'dusk', 'night', 'timeless_indoors']),
    weather: z.enum([
      'clear',
      'rain',
      'storm',
      'snow',
      'fog',
      'oppressive_heat',
      'none',
    ]),
  }),
  musical_direction: z.object({
    target_bpm_range: z.array(z.number().int().min(0).max(300)).length(2),
    suggested_genres: strings,
    lead_instruments: strings,
    avoid_elements: strings,
    search_queries: strings.min(2).max(3),
    audio_embedding_prompt: z.string().max(1500),
  }),
  transition_in: z.object({
    type: z.enum([
      'gradual_crossfade',
      'dramatic_cut',
      'swell',
      'hold_previous',
    ]),
    crossfade_ms: z.number().int().min(500).max(15000),
  }),
});
export const analysisSchema = z.object({
  entities: z.array(entitySchema).max(100),
  chapter_id: z.string().max(100),
  chapter_summary: z.string().max(1000),
  dominant_genre: z.enum([
    'high_fantasy',
    'dark_fantasy',
    'sci_fi',
    'cyberpunk',
    'horror',
    'thriller_mystery',
    'historical',
    'romance',
    'contemporary_drama',
    'litrpg_progression',
    'post_apocalyptic',
    'cozy_slice_of_life',
  ]),
  scenes: z.array(sceneSchema).min(1).max(100),
});
export type Analysis = z.infer<typeof analysisSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export function validateAnalysis(value: unknown, chapter: Chapter): Analysis {
  if (!value || typeof value !== 'object') throw new Error('Invalid analysis');
  const raw = value as Record<string, unknown>;
  const a = analysisSchema.parse({
    ...raw,
    chapter_id: chapter.hash,
    scenes: Array.isArray(raw.scenes)
      ? raw.scenes.map((s) => ({ ...s, word_count: 1 }))
      : raw.scenes,
  });
  let next = 0;
  const ids = new Set<string>();
  for (const s of a.scenes) {
    if (
      s.start_paragraph !== next ||
      s.end_paragraph < s.start_paragraph ||
      s.end_paragraph >= chapter.paragraphs.length ||
      ids.has(s.scene_id)
    )
      throw new Error('Invalid scene coverage');
    if (
      s.musical_direction.target_bpm_range[0] >
      s.musical_direction.target_bpm_range[1]
    )
      throw new Error('Invalid BPM range');
    if (
      !s.musical_direction.avoid_elements.some((x) => /vocals|lyrics/i.test(x))
    )
      throw new Error('Instrumental-only constraint missing');
    s.word_count = Math.max(
      1,
      chapter.paragraphs
        .slice(s.start_paragraph, s.end_paragraph + 1)
        .reduce((n, p) => n + words(p), 0),
    );
    ids.add(s.scene_id);
    next = s.end_paragraph + 1;
  }
  if (next !== chapter.paragraphs.length)
    throw new Error('Incomplete scene coverage');
  return a;
}
export function neutralAnalysis(chapter: Chapter): Analysis {
  return {
    entities: [],
    chapter_id: chapter.hash,
    chapter_summary:
      'Нейтральный локальный профиль: содержание не оценено моделью.',
    dominant_genre: 'contemporary_drama',
    scenes: [
      {
        cue: 'slice_of_life',
        intensity: 1,
        setting: 'neutral',
        ambient: 'none',
        entities: [],
        scene_id: 'neutral',
        start_paragraph: 0,
        end_paragraph: Math.max(0, chapter.paragraphs.length - 1),
        word_count: Math.max(1, chapter.wordCount),
        affect: {
          primary_mood: 'serene',
          secondary_mood: 'neutral',
          valence: 0,
          arousal: 0.2,
          tension: 0.1,
          pacing: 'moderate',
        },
        narrative_context: {
          setting_archetype: 'unknown',
          environment_tags: [],
          time_of_day: 'timeless_indoors',
          weather: 'none',
        },
        musical_direction: {
          target_bpm_range: [60, 80],
          suggested_genres: ['ambient'],
          lead_instruments: ['soft piano'],
          avoid_elements: ['vocals', 'lyrics'],
          search_queries: [
            'neutral instrumental ambient',
            'quiet instrumental reading',
          ],
          audio_embedding_prompt:
            'Quiet neutral instrumental ambience without vocals.',
        },
        transition_in: { type: 'hold_previous', crossfade_ms: 5000 },
      },
    ],
  };
}
