import 'fake-indexeddb/auto';
import { afterEach, expect, test, vi } from 'vitest';
import { Database } from '../storage/repository';
import type { Chapter } from '../core/model';
import { neutralAnalysis, validateAnalysis } from './schema';
import { cacheKey, InvalidAnalysis, type ChapterAnalyzer } from './analyzer';
import {
  AnalysisQueue,
  backoff,
  defaultAnalysisSettings,
  nextAllowed,
  priority,
} from './queue';
const chapter: Chapter = {
  id: 'b:0',
  bookId: 'b',
  index: 0,
  title: 'Example',
  href: '0',
  hash: 'hash',
  paragraphs: ['One two', 'Three four'],
  wordCount: 4,
  chunks: [],
};
const databases: Database[] = [];
afterEach(async () => {
  for (const db of databases) await db.delete();
  databases.length = 0;
});
test('schema validates values, coverage and instrumental constraints', () => {
  const a = neutralAnalysis(chapter);
  expect(validateAnalysis(a, chapter).scenes[0].word_count).toBe(4);
  for (const change of [
    (b: typeof a) => {
      b.scenes[0].affect.tension = 2;
    },
    (b: typeof a) => {
      b.scenes[0].end_paragraph = 7;
    },
    (b: typeof a) => {
      b.scenes[0].start_paragraph = 1;
    },
    (b: typeof a) => {
      b.scenes[0].end_paragraph = 0;
    },
    (b: typeof a) => {
      b.chapter_id = 'other';
    },
    (b: typeof a) => {
      b.scenes[0].musical_direction.avoid_elements = [];
    },
    (b: typeof a) => {
      b.scenes[0].musical_direction.target_bpm_range = [90, 60];
    },
  ]) {
    const copy = structuredClone(a);
    change(copy);
    expect(() => validateAnalysis(copy, chapter)).toThrow();
  }
});
test('cache identity includes model and stable version fields', () => {
  expect(cacheKey('h', 'm')).not.toBe(cacheKey('h', 'm2'));
  expect(JSON.parse(cacheKey('h', 'm'))).toHaveLength(4);
});
test('priority: current, next two, then rest', () => {
  expect(
    [0, 1, 2, 3, 4, 5].sort((a, b) => priority(a, 2) - priority(b, 2)),
  ).toEqual([2, 3, 4, 0, 1, 5]);
});
test('backoff doubles, is capped, and respects retry-after', () => {
  expect(backoff(0)).toBe(30000);
  expect(backoff(1)).toBe(60000);
  expect(backoff(100)).toBe(3600000);
  expect(backoff(0, 120000)).toBe(120000);
});
test('RPM, TPM and rolling daily quota all gate requests', () => {
  const limits = { rpm: 2, tpm: 100, rpd: 3 };
  expect(nextAllowed([{ at: 0, tokens: 60 }], 50, limits, 1000)).toBe(60000);
  expect(
    nextAllowed(
      [
        { at: 0, tokens: 10 },
        { at: 1, tokens: 10 },
      ],
      1,
      limits,
      1000,
    ),
  ).toBe(60000);
  expect(
    nextAllowed(
      [
        { at: 0, tokens: 1 },
        { at: 1, tokens: 1 },
        { at: 2, tokens: 1 },
      ],
      1,
      limits,
      70000,
    ),
  ).toBe(86400000);
  expect(nextAllowed([], 50, limits, 1000)).toBe(1000);
});
function setup(fn: ChapterAnalyzer['analyze']) {
  const db = new Database(crypto.randomUUID());
  databases.push(db);
  let now = 100000;
  const analyzer: ChapterAnalyzer = {
    id: 'test',
    version: '1',
    capabilities: {
      runsLocally: true,
      supportsBatch: false,
      maxInputTokens: 1000000,
    },
    estimateCost: () => ({ inputTokens: 0, outputTokens: 0, usd: 0 }),
    analyze: fn,
  };
  const make = () =>
    new AnalysisQueue(
      db,
      () => analyzer,
      () => now,
    );
  return {
    db,
    make,
    advance: (ms: number) => {
      now += ms;
    },
    settings: {
      ...defaultAnalysisSettings,
      enabled: true,
      consent: true,
      apiKey: 'test',
    },
  };
}
test('persisted queue resumes after reload and cached chapters do not call provider', async () => {
  const analyze = vi.fn(async () => neutralAnalysis(chapter));
  const { db, make, settings } = setup(analyze);
  await db.chapters.put(chapter);
  await make().enqueue([chapter], 0, settings.model);
  await make().step(settings);
  await make().step(settings);
  expect(analyze).toHaveBeenCalledTimes(1);
  expect(await db.analyses.count()).toBe(1);
  expect(await db.scenes.count()).toBe(1);
  expect((await db.queue.toArray())[0].status).toBe('done');
});
test('invalid analysis retries once then persists explicit heuristic fallback', async () => {
  const analyze = vi.fn(async () => {
    throw new InvalidAnalysis();
  });
  const { db, make, settings, advance } = setup(analyze);
  await db.chapters.put(chapter);
  const q = make();
  await q.enqueue([chapter], 0, settings.model);
  await q.step(settings);
  advance(61000);
  await q.step(settings);
  expect(analyze).toHaveBeenCalledTimes(2);
  expect((await db.analyses.toArray())[0].source).toBe('heuristic');
});
test('429 persists backoff and retry reservations, without poisoning cache', async () => {
  const analyze = vi.fn(async () => {
    throw { status: 429 };
  });
  const { db, make, settings, advance } = setup(analyze);
  await db.chapters.put(chapter);
  await make().enqueue([chapter], 0, settings.model);
  await make().step(settings);
  await make().step(settings);
  expect(analyze).toHaveBeenCalledTimes(1);
  expect(await db.analyses.count()).toBe(0);
  expect((await db.queue.toArray())[0].due).toBe(130000);
  advance(31000);
  await make().step(settings);
  expect(analyze).toHaveBeenCalledTimes(2);
  expect((await db.queue.toArray())[0].due).toBe(191000);
});
test('consent, key and enable switch gate all network calls', async () => {
  const analyze = vi.fn(async () => neutralAnalysis(chapter));
  const { db, make, settings } = setup(analyze);
  await db.chapters.put(chapter);
  const q = make();
  await q.enqueue([chapter], 0, settings.model);
  await q.step({ ...settings, consent: false });
  await q.step({ ...settings, apiKey: '' });
  await q.step({ ...settings, enabled: false });
  expect(analyze).not.toHaveBeenCalled();
});
