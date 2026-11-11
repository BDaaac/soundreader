import { expect, test } from 'vitest';
import { chunkParagraphs, decodeText, hash, normalize, splitTxt } from './text';
test('normalization and SHA-256 are stable across whitespace and Unicode forms', async () => {
  expect(await hash(normalize(' e\u0301  \n тест '))).toBe(
    await hash(normalize('é тест')),
  );
  expect(await hash('abc')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});
test('chunks preserve whole paragraphs and cover every index once', () => {
  expect(chunkParagraphs(['one two', 'three four', 'five'], 3)).toEqual([
    { start: 0, end: 1, wordCount: 4 },
    { start: 2, end: 2, wordCount: 1 },
  ]);
  expect(chunkParagraphs([])).toEqual([]);
});
test('Russian and English chapter headers preserve preface and paragraphs', () => {
  const cs = splitTxt(
    'Вступление\n\nГлава 1. Начало\n\nТекст\n\nChapter II\n\nEnd',
  );
  expect(cs.map((c) => c.title)).toEqual([
    'Начало',
    'Глава 1. Начало',
    'Chapter II',
  ]);
  expect(cs[1].paragraphs).toEqual(['Глава 1. Начало', 'Текст']);
  expect(splitTxt('Это глава 1 внутри предложения.')).toHaveLength(1);
});
test('UTF-8 and Windows-1251 decode Russian', () => {
  expect(decodeText(new TextEncoder().encode('Привет'))).toBe('Привет');
  expect(decodeText(new Uint8Array([207, 240, 232, 226, 229, 242]))).toBe(
    'Привет',
  );
});
