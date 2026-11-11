import { z } from 'zod';
import type { Chapter } from '../core/model';
import {
  analysisSchema,
  sceneSchema,
  validateAnalysis,
  type Analysis,
} from './schema';
import { systemPrompt, type StoryContext } from './prompt';
export const ANALYZER_VERSION = 'gemini-1';
export const PROMPT_VERSION = 'ru-editor-context-7';
export interface AnalyzeRequest {
  context?: StoryContext;
  reviewNotes?: string;
  chapter: Chapter;
  book: { title?: string; author?: string; language: string };
}
export interface ChapterAnalyzer {
  readonly id: string;
  readonly version: string;
  readonly capabilities: {
    maxInputTokens: number;
    supportsBatch: boolean;
    runsLocally: boolean;
  };
  estimateCost(input: AnalyzeRequest): {
    inputTokens: number;
    outputTokens: number;
    usd: number;
  };
  analyzeBatch?(
    inputs: AnalyzeRequest[],
    signal?: AbortSignal,
  ): Promise<(Analysis | undefined)[]>;
  analyze(input: AnalyzeRequest, signal?: AbortSignal): Promise<Analysis>;
}
export const cacheKey = (chapterHash: string, model: string) =>
  JSON.stringify([chapterHash, ANALYZER_VERSION, PROMPT_VERSION, model]);
export const estimatedTokens = (c: Chapter) =>
  c.paragraphs.join('\n').length + 4000; // deliberately conservative for Cyrillic and schema
export class InvalidAnalysis extends Error {}
export const packetTimeout = (sections: number) =>
  90000 * Math.max(1, sections);
export interface ResponseMetrics {
  latencyMs: number;
  usage: unknown;
  headers: Record<string, string>;
}
export class GeminiAnalyzer implements ChapterAnalyzer {
  readonly id = 'gemini';
  readonly version = ANALYZER_VERSION;
  readonly capabilities = {
    maxInputTokens: 1048576,
    supportsBatch: true,
    runsLocally: false,
  };
  constructor(
    private key: string,
    private model: string,
    private onResponse?: (metrics: ResponseMetrics) => void,
  ) {}
  estimateCost({ chapter }: AnalyzeRequest) {
    return {
      inputTokens: estimatedTokens(chapter),
      outputTokens: 16384,
      usd: 0,
    };
  }
  async analyze(input: AnalyzeRequest, signal?: AbortSignal) {
    const result = (await this.analyzeBatch([input], signal))[0];
    if (!result) throw new InvalidAnalysis('Invalid section');
    return result;
  }
  async analyzeBatch(inputs: AnalyzeRequest[], signal?: AbortSignal) {
    const single = inputs.length === 1;
    const modelSchema = analysisSchema.omit({ chapter_id: true }).extend({
      scenes: z
        .array(sceneSchema.omit({ word_count: true }))
        .min(1)
        .max(30),
    });
    const schema = single
      ? modelSchema
      : z.object({
          sections: z
            .array(
              z.object({
                section: z.number().int().min(0),
                analysis: modelSchema,
              }),
            )
            .length(inputs.length),
        });
    const { GoogleGenAI } = await import('@google/genai');
    const client = new GoogleGenAI({ apiKey: this.key });
    const started = performance.now();
    const pending = client.interactions.create(
      {
        model: this.model,
        store: false,
        system_instruction: systemPrompt,
        input: JSON.stringify({
          referenceOnly: inputs[0]?.context ?? { storySoFar: '', entities: [] },
          sections: inputs.map(({ chapter, reviewNotes }, section) => ({
            section,
            ...(reviewNotes ? { editorialReview: reviewNotes } : {}),
            wordCount: chapter.wordCount,
            paragraphCount: chapter.paragraphs.length,
            lastParagraph: chapter.paragraphs.length - 1,
            paragraphs: chapter.paragraphs.map((text, index) => ({
              index,
              text,
            })),
          })),
          outputRule:
            'Only schema JSON; keep each section independent; exact inclusive endpoints.',
        }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: modelJsonSchema(schema),
        },
        generation_config: {
          max_output_tokens: Math.min(65536, 16384 * inputs.length),
        },
      },
      { signal, timeout: packetTimeout(inputs.length), maxRetries: 0 },
    );
    const result = await pending;
    this.onResponse?.({
      latencyMs: Math.round(performance.now() - started),
      usage: result.usage,
      headers: Object.fromEntries(
        Object.entries(result.sdkHttpResponse?.headers ?? {}).filter(([k]) =>
          /ratelimit|rate-limit|retry-after/i.test(k),
        ),
      ),
    });
    try {
      const parsed = JSON.parse(result.output_text ?? '');
      const rows = single
        ? [{ section: 0, analysis: parsed }]
        : parsed.sections;
      if (!Array.isArray(rows)) throw new InvalidAnalysis();
      return inputs.map(({ chapter }, index) => {
        const matches = rows.filter((row) => row?.section === index);
        if (matches.length !== 1) return undefined;
        try {
          return validateAnalysis(matches[0].analysis, chapter);
        } catch {
          return undefined;
        }
      });
    } catch {
      throw new InvalidAnalysis('Ответ модели не соответствует схеме сцен.');
    }
  }
}

// Range/length checks remain in local Zod validation; nested bounds can exceed
// the provider constraint-state budget even for a three-section packet.
// Keep the wire schema inside Google's supported subset.
export function modelJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return value;
    const obj = value as Record<string, unknown>;
    if (
      Array.isArray(obj.anyOf) &&
      obj.anyOf.every((x) => typeof x.const === 'number')
    )
      return { type: 'integer', enum: obj.anyOf.map((x) => x.const) };
    return Object.fromEntries(
      Object.entries(obj)
        .filter(
          ([k]) =>
            ![
              '$schema',
              'minimum',
              'maximum',
              'exclusiveMinimum',
              'exclusiveMaximum',
              'minItems',
              'maxItems',
              'minLength',
              'maxLength',
            ].includes(k),
        )
        .map(([k, v]) => [k, visit(v)]),
    );
  };
  return visit(z.toJSONSchema(schema)) as Record<string, unknown>;
}
