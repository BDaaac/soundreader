import { detectTxtLayout } from './text';
import {
  singleNewline,
  hardWrapped,
  mixed,
  lineParagraphs,
  wrappedBlocks,
} from './txt-layout.fixtures';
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

test('R1: document and block layout detection preserves all three TXT conventions', () => {
  expect(detectTxtLayout(singleNewline)).toBe('lines');
  expect(detectTxtLayout(hardWrapped)).toBe('wrapped');
  expect(detectTxtLayout(mixed)).toBe('mixed');
  expect(paragraphs(singleNewline)).toEqual(lineParagraphs);
  expect(paragraphs(hardWrapped)).toEqual(
    wrappedBlocks.map((b) => b.replaceAll('\n', ' ')),
  );
  expect(paragraphs(mixed)).toEqual([
    wrappedBlocks[0].replaceAll('\n', ' '),
    '* * *',
    ...lineParagraphs,
    wrappedBlocks[1].replaceAll('\n', ' '),
  ]);
  expect(splitTxt('Глава 1\n\n' + singleNewline)[0].paragraphs).toHaveLength(
    21,
  );
  expect(splitTxt('Глава 1\n\n' + mixed)[0].paragraphs).toHaveLength(24);
});
test('R1: interior scene breaks and indented dialogue preserve independent paragraphs', () => {
  const text =
    lineParagraphs.slice(0, 10).join('\n') +
    '\n\n* * *\n\n' +
    lineParagraphs.slice(10).join('\n');
  expect(paragraphs(text)).toHaveLength(21);
  expect(
    paragraphs(
      '  Незаконченное размышление\n  Продолжение другого героя\n\n— Новая реплика\n— Ответ',
    ),
  ).toHaveLength(4);
});

test('R1: mixed wrapped prose and short unpunctuated paragraphs use local length evidence', () => {
  const short = Array.from({ length: 10 }, (_, i) => `Short paragraph ${i}`);
  const text = wrappedBlocks[0] + '\n\n' + short.join('\n');
  expect(detectTxtLayout(text)).toBe('mixed');
  expect(paragraphs(text)).toEqual([
    wrappedBlocks[0].replaceAll('\n', ' '),
    ...short,
  ]);
});

test.each(['  ', '— '])(
  'S3: marked long unfinished paragraphs remain separate (%s)',
  (prefix) => {
    const lines = Array.from(
      { length: 4 },
      (_, i) =>
        prefix +
        `Speaker ${i} describes a long unfinished thought with no terminal punctuation`,
    );
    expect(paragraphs(lines.join('\n'))).toEqual(lines.map((l) => l.trim()));
  },
);

test('S3: a short ambiguous chapter inherits the wrapped document layout', () => {
  const result = splitTxt(
    'Chapter 1\n\n' +
      hardWrapped +
      '\n\nChapter 2\n\nSmall trailing fragment\ncontinued here',
  );
  expect(result).toHaveLength(2);
  expect(result[1].paragraphs).toEqual([
    'Chapter 2',
    'Small trailing fragment continued here',
  ]);
});
