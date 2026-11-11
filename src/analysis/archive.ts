import { z } from 'zod';
import type { Chapter } from '../core/model';
import { analysisSchema, validateAnalysis } from './schema';
export const archiveSchema = z.object({
  format: z.literal('soundreader-analysis'),
  version: z.literal(1),
  bookHash: z.string().min(1),
  model: z.string().min(1),
  promptVersion: z.string().min(1),
  from: z.number().int().positive(),
  to: z.number().int().positive(),
  sections: z
    .array(
      z.object({
        section: z.number().int().positive(),
        chapterHash: z.string(),
        analysis: analysisSchema,
      }),
    )
    .min(1)
    .max(10000),
});
export type AnalysisArchive = z.infer<typeof archiveSchema>;
export function validateArchive(
  value: unknown,
  bookHash: string,
  chapters: Chapter[],
) {
  const archive = archiveSchema.parse(value);
  if (archive.bookHash !== bookHash)
    throw new Error('JSON относится к другой книге.');
  const seen = new Set<number>();
  for (const row of archive.sections) {
    const c = chapters.find((c) => c.index === row.section - 1);
    if (
      seen.has(row.section) ||
      !c ||
      c.hash !== row.chapterHash ||
      row.section < archive.from ||
      row.section > archive.to
    )
      throw new Error('Номер или содержимое раздела не совпадает с книгой.');
    seen.add(row.section);
    row.analysis = validateAnalysis(row.analysis, c);
  }
  return archive;
}
