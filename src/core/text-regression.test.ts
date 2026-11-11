import { test, expect } from 'vitest';
import { paragraphs, splitTxt } from './text';
test('M7: single-newline paragraphs and word-numbered headings remain independent', () => {
  const result = splitTxt(
    'Глава первая\n  Первый абзац.\n  Второй абзац.\nГлава 2\nТретий абзац.\nЧетвёртый абзац.',
  );
  expect(result).toHaveLength(2);
  expect(result[0].paragraphs).toEqual([
    'Глава первая',
    'Первый абзац.',
    'Второй абзац.',
  ]);
  expect(result[1].paragraphs).toHaveLength(3);
});

test('N2: five blank-separated hard-wrapped paragraphs stay five paragraphs', () => {
  const blocks = Array.from({ length: 5 }, (_, i) =>
    Array.from(
      { length: 6 },
      (_, j) => `Block ${i} line ${j} continues without sentence termination`,
    ).join('\n'),
  );
  const text = blocks.join('\n\n');
  expect(paragraphs(text)).toEqual(blocks.map((b) => b.replaceAll('\n', ' ')));
  expect(splitTxt('Chapter 1\n\n' + text)[0].paragraphs).toHaveLength(6);
});
test('M7: chapter padding does not merge single-newline paragraphs', () => {
  expect(
    splitTxt('Глава 1\n\nПервый абзац.\nВторой абзац.\n\n')[0].paragraphs,
  ).toEqual(['Глава 1', 'Первый абзац.', 'Второй абзац.']);
});
