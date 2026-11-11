import 'fake-indexeddb/auto';
import { test, expect, vi } from 'vitest';
import { Database } from '../storage/repository';
import { neutralAnalysis } from './schema';
import { importAnalysisArchive } from './importArchive';
import { AnalysisQueue, defaultAnalysisSettings } from './queue';
import { cacheKey, PROMPT_VERSION } from './analyzer';
import type { Chapter } from '../core/model';
test('offline archive validates every section before writing and prevents new Gemini requests', async () => {
  const db = new Database('archive-' + Math.random());
  const chapter: Chapter = {
    id: 'c',
    bookId: 'b',
    index: 0,
    hash: 'h',
    title: 't',
    href: 'x',
    paragraphs: ['one', 'two'],
    wordCount: 2,
  };
  await db.books.put({
    id: 'b',
    hash: 'book',
    title: 'book',
    author: '',
    format: 'epub',
    fileName: 'x',
    importedAt: 0,
    chapterCount: 1,
  });
  await db.chapters.put(chapter);
  const archive = {
    format: 'soundreader-analysis',
    version: 1,
    bookHash: 'book',
    model: 'gemini-3.5-flash-lite',
    promptVersion: PROMPT_VERSION,
    from: 1,
    to: 1,
    sections: [
      { section: 1, chapterHash: 'h', analysis: neutralAnalysis(chapter) },
    ],
  };
  try {
    await expect(
      importAnalysisArchive({ ...archive, bookHash: 'wrong' }, 'b', db),
    ).rejects.toThrow();
    await expect(
      importAnalysisArchive(
        { ...archive, sections: [...archive.sections, ...archive.sections] },
        'b',
        db,
      ),
    ).rejects.toThrow();
    const bad = structuredClone(archive);
    bad.sections[0].analysis.scenes[0].end_paragraph = 2;
    await expect(importAnalysisArchive(bad, 'b', db)).rejects.toThrow();
    expect(await db.analyses.count()).toBe(0);
    expect(await importAnalysisArchive(archive, 'b', db)).toBe(1);
    expect((await db.analyses.get(cacheKey('h', archive.model)))?.source).toBe(
      'gemini',
    );
    const create = vi.fn();
    const queue = new AnalysisQueue(db, create);
    await queue.enqueue([chapter], 0, archive.model);
    await queue.step({
      ...defaultAnalysisSettings,
      apiKey: 'test',
      enabled: true,
      consent: true,
    });
    expect(create).not.toHaveBeenCalled();
    expect((await db.settings.get('analysis'))?.value).toMatchObject({
      enabled: false,
      bulkModel: archive.model,
    });
  } finally {
    await db.delete();
  }
});
