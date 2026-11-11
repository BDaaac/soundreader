import { expect, test, vi } from 'vitest';
import { GeminiAnalyzer, InvalidAnalysis } from './analyzer';
import { neutralAnalysis } from './schema';
import type { Chapter } from '../core/model';
const create = vi.hoisted(() => vi.fn());
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    interactions = { create };
  },
}));
const chapter = { hash: 'local-hash', paragraphs: ['a', 'b'] } as Chapter;
test('batch wire schema omits local fields, uses numeric enum and validates ordered per-section results', async () => {
  const response = neutralAnalysis(chapter);
  const wire = JSON.parse(JSON.stringify(response));
  delete wire.chapter_id;
  delete wire.scenes[0].word_count;
  create.mockResolvedValue({
    output_text: JSON.stringify({
      sections: [
        { section: 0, analysis: wire },
        { section: 1, analysis: wire },
      ],
    }),
  });
  const analyzer = new GeminiAnalyzer('fixture', 'bulk-model');
  const output = await analyzer.analyzeBatch([
    { chapter, book: { language: 'ru' } },
    { chapter: { ...chapter, hash: 'second' }, book: { language: 'ru' } },
  ]);
  expect(output.map((a) => a.chapter_id)).toEqual(['local-hash', 'second']);
  expect(output[0].scenes[0].word_count).toBe(2);
  const args = create.mock.calls[0][0];
  expect(args.model).toBe('bulk-model');
  expect(args.store).toBe(false);
  expect(JSON.stringify(args.response_format.schema)).not.toMatch(
    /chapter_id|word_count|exclusiveMinimum|const/,
  );
  expect(JSON.stringify(args.response_format.schema)).toContain(
    '"enum":[1,2,3]',
  );
  expect(args.generation_config.max_output_tokens).toBe(32768);
  create.mockResolvedValue({
    output_text: JSON.stringify({
      sections: [
        { section: 1, analysis: wire },
        { section: 0, analysis: wire },
      ],
    }),
  });
  await expect(
    analyzer.analyzeBatch([
      { chapter, book: { language: 'ru' } },
      { chapter, book: { language: 'ru' } },
    ]),
  ).rejects.toBeInstanceOf(InvalidAnalysis);
});
