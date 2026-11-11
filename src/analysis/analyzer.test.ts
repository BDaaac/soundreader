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
    {
      chapter,
      book: { language: 'ru' },
      reviewNotes: 'No insects are described.',
    },
    { chapter: { ...chapter, hash: 'second' }, book: { language: 'ru' } },
  ]);
  expect(output.map((a) => a?.chapter_id)).toEqual(['local-hash', 'second']);
  expect(output[0]?.scenes[0].word_count).toBe(2);
  const args = create.mock.calls[0][0];
  expect(args.model).toBe('bulk-model');
  expect(args.store).toBe(false);
  expect(JSON.parse(args.input).sections[0]).toMatchObject({
    editorialReview: 'No insects are described.',
    paragraphCount: 2,
    lastParagraph: 1,
  });
  expect(args.system_instruction).toContain(
    'exact English strings "vocals" and "lyrics"',
  );
  expect(JSON.stringify(args.response_format.schema)).not.toMatch(
    /chapter_id|word_count|minimum|maximum|Minimum|Maximum|minItems|maxItems|minLength|maxLength|const/,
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
  const reordered = await analyzer.analyzeBatch([
    { chapter, book: { language: 'ru' } },
    { chapter: { ...chapter, hash: 'second' }, book: { language: 'ru' } },
  ]);
  expect(reordered.map((a) => a?.chapter_id)).toEqual(['local-hash', 'second']);
});
test('N3: one invalid or missing section does not discard other valid sections; timeout scales', async () => {
  const good = neutralAnalysis(chapter);
  const bad = structuredClone(good);
  bad.scenes[0].end_paragraph = 100;
  create.mockResolvedValue({
    output_text: JSON.stringify({
      sections: [
        { section: 0, analysis: good },
        { section: 1, analysis: bad },
        { section: 3, analysis: good },
      ],
    }),
  });
  const inputs = Array.from({ length: 4 }, (_, i) => ({
    chapter: { ...chapter, hash: `h${i}` },
    book: { language: 'ru' },
  }));
  const result = await new GeminiAnalyzer('fixture', 'm').analyzeBatch(inputs);
  expect(result.map((a) => a?.chapter_id)).toEqual([
    'h0',
    undefined,
    undefined,
    'h3',
  ]);
  expect(create.mock.lastCall?.[1].timeout).toBe(360000);
  create.mockResolvedValue({ output_text: 'truncated json' });
  await expect(
    new GeminiAnalyzer('fixture', 'm').analyzeBatch(inputs),
  ).rejects.toBeInstanceOf(InvalidAnalysis);
});

test('provider-friendly wire bounds do not weaken local validation', async () => {
  const bad = neutralAnalysis(chapter);
  bad.scenes[0].affect.tension = 2;
  create.mockResolvedValue({ output_text: JSON.stringify(bad) });
  await expect(
    new GeminiAnalyzer('fixture', 'm').analyze({
      chapter,
      book: { language: 'ru' },
    }),
  ).rejects.toBeInstanceOf(InvalidAnalysis);
});

test.each(['endpoint', 'instrumental marker'])(
  'live regression: malformed %s is never accepted as final analysis',
  async (problem) => {
    const bad = neutralAnalysis(chapter);
    if (problem === 'endpoint')
      bad.scenes[0].end_paragraph = chapter.paragraphs.length;
    else bad.scenes[0].musical_direction.avoid_elements = [];
    create.mockResolvedValue({ output_text: JSON.stringify(bad) });
    await expect(
      new GeminiAnalyzer('fixture', 'm').analyze({
        chapter,
        book: { language: 'ru' },
      }),
    ).rejects.toBeInstanceOf(InvalidAnalysis);
  },
);
