import { expect, test } from 'vitest';
import { fixtureEpub } from '../../tests/fixture';
import { parseBook } from './parser';
test('EPUB follows spine, titles and stable paragraph indices', async () => {
  const b = await parseBook(fixtureEpub(), 'epub', 'fixture.epub');
  expect(b.title).toBe('Тестовая история');
  expect(b.chapters).toHaveLength(2);
  expect(b.chapters[1].title).toBe('Глава 2');
  expect(b.chapters[0].paragraphs).toHaveLength(46);
  expect(b.chapters[0].paragraphs[0]).toBe('Глава 1');
});
test('FB2 sections align with foliate first-body children', async () => {
  const bytes = new TextEncoder().encode(
    '<FictionBook><description><title-info><book-title>Книга</book-title></title-info></description><body><section><title><p>Глава 1</p></title><p>Пример текста.</p></section><section><title><p>Глава 2</p></title><p>Другой текст.</p></section></body></FictionBook>',
  );
  const b = await parseBook(bytes, 'fb2', 'test.fb2');
  expect(b.chapters).toHaveLength(2);
  expect(b.chapters[0].paragraphs).toEqual(['Глава 1', 'Пример текста.']);
});
