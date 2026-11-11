import { test, expect } from 'vitest';
import { splitTxt } from './text';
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
