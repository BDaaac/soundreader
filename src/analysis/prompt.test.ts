import { expect, test } from 'vitest';
import { groundedReference, rollingContext } from './prompt';
import { neutralAnalysis } from './schema';
import type { Chapter } from '../core/model';
test('hallucinated names and their summary cannot contaminate subsequent context', () => {
  const chapter = {
    hash: 'h',
    paragraphs: ['Сюй Сяошоу поговорил со Старейшиной Саном.'],
    wordCount: 6,
  } as Chapter;
  const a = neutralAnalysis(chapter);
  a.entities = [
    { kind: 'character', name: 'Сюй Сяошоу' },
    { kind: 'character', name: 'Сан' },
    { kind: 'character', name: 'Схуй Схаравашай' },
  ];
  a.chapter_summary = 'Схуй Схаравашай победил.';
  const context = rollingContext([groundedReference(a, chapter.paragraphs)]);
  expect(context.entities.map((e) => e.name)).toEqual(['Сюй Сяошоу', 'Сан']);
  expect(context.storySoFar).toBe('');
  expect(a.entities).toHaveLength(3);
  a.entities.pop();
  a.chapter_summary = 'Разговор с наставником.';
  expect(
    rollingContext([groundedReference(a, chapter.paragraphs)]).storySoFar,
  ).toBe(a.chapter_summary);
});
