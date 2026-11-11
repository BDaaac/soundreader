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
  retryAfter,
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
  ).toEqual([2, 3, 4, 5, 1, 0]);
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
    analyzer,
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
test('invalid analysis backs off without caching a final heuristic', async () => {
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
  expect(await db.analyses.count()).toBe(0);
  expect((await db.queue.toArray())[0].status).toBe('pending');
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

test.each([400, 401, 403, 404])(
  'B2/M2: HTTP %s pauses across reload, releases quota and resumes only after config changes',
  async (status) => {
    const analyze = vi
      .fn()
      .mockRejectedValue({ status, message: 'API_KEY_INVALID' });
    const { db, make, settings, advance } = setup(analyze);
    await db.chapters.put(chapter);
    await make().enqueue([chapter], 0, settings.model);
    await make().step(settings);
    for (let i = 0; i < 5; i++) {
      advance(86400000);
      await make().step(settings);
    }
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(await db.analyses.count()).toBe(0);
    expect((await db.settings.get(`usage:${settings.model}`))?.value).toEqual(
      [],
    );
    expect((await db.queue.toArray())[0].validationFailures).toBe(0);
    analyze.mockResolvedValue(neutralAnalysis(chapter));
    await make().step({ ...settings, apiKey: 'corrected' });
    expect(analyze).toHaveBeenCalledTimes(2);
    expect((await db.analyses.toArray())[0].source).toBe('gemini');
  },
);
test('B2: client owns chapter identity and word counts; reanalysis clears final cache', async () => {
  expect(
    validateAnalysis(
      { ...neutralAnalysis(chapter), chapter_id: 'wrong' },
      chapter,
    ).chapter_id,
  ).toBe(chapter.hash);
  const { db, make, settings } = setup(async () => neutralAnalysis(chapter));
  await db.chapters.put(chapter);
  await make().enqueue([chapter], 0, settings.model);
  await make().step(settings);
  await make().reanalyze(chapter, settings.model);
  expect(await db.analyses.count()).toBe(0);
  expect(await db.scenes.count()).toBe(0);
  expect((await db.queue.toArray())[0].status).toBe('pending');
});
test('M1: one bounded request covers consecutive forward sections with per-section cache keys', async () => {
  const { db, make, settings, analyzer } = setup(vi.fn());
  const chapters = Array.from({ length: 10 }, (_, index) => ({
    ...chapter,
    index,
    id: `b:${index}`,
    hash: `h${index}`,
  }));
  const batch = vi.fn(
    async (
      inputs: Parameters<NonNullable<ChapterAnalyzer['analyzeBatch']>>[0],
    ) => inputs.map((x) => neutralAnalysis(x.chapter)),
  );
  analyzer.analyzeBatch = batch;
  await db.chapters.bulkPut(chapters);
  await make().enqueue(chapters, 0, settings.model);
  await make().enqueue(chapters, 5, settings.model);
  await make().step({ ...settings, batchTokens: 10000 });
  expect(batch).toHaveBeenCalledTimes(1);
  expect(batch.mock.calls[0][0].map((x) => x.chapter.index)).toEqual([5, 6]);
  expect((await db.analyses.toArray()).map((r) => r.key).sort()).toEqual(
    [cacheKey('h5', settings.model), cacheKey('h6', settings.model)].sort(),
  );
  expect(
    (await db.settings.get(`usage:${settings.model}`))?.value,
  ).toHaveLength(1);
});

test('Minor 4: RetryInfo is read from SDK JSON message or structured details', () => {
  expect(
    retryAfter({ message: '{"error":{"details":[{"retryDelay":"37s"}]}}' }, 0),
  ).toBe(37000);
  expect(retryAfter({ error: { details: [{ retryDelay: '1.5s' }] } }, 0)).toBe(
    1500,
  );
});

const makeChapters = (length: number) =>
  Array.from({ length }, (_, index) => ({
    ...chapter,
    index,
    id: `b:${index}`,
    hash: `h${index}`,
  }));
test('N1: TPM gating preserves the first packet across ticks and reloads', async () => {
  const { db, make, settings, analyzer, advance } = setup(vi.fn());
  const chapters = makeChapters(3);
  chapters[0].paragraphs = ['x'.repeat(51000)]; // 55k plus 15k + 15k
  chapters[1].paragraphs = chapters[2].paragraphs = ['x'.repeat(11000)];
  const batch = vi.fn(
    async (
      inputs: Parameters<NonNullable<ChapterAnalyzer['analyzeBatch']>>[0],
    ) => inputs.map((i) => neutralAnalysis(i.chapter)),
  );
  analyzer.analyzeBatch = batch;
  await db.chapters.bulkPut(chapters);
  await make().enqueue(chapters, 0, settings.model);
  await db.settings.put({
    key: `usage:${settings.model}`,
    value: [{ at: 88000, tokens: 30000 }],
  });
  const limited = { ...settings, tpm: 100000 };
  for (let i = 0; i < 20; i++) {
    await make().step(limited);
    advance(2000);
  }
  expect(batch).not.toHaveBeenCalled();
  expect((await db.queue.toArray()).map((j) => j.due)).toEqual([0, 0, 0]);
  advance(8000);
  await make().step(limited);
  expect(batch.mock.calls[0][0].map((i) => i.chapter.index)).toEqual([0, 1, 2]);
});
test('N3: cache good sections immediately and retry only the invalid section singly after reload', async () => {
  const { db, make, settings, analyzer, advance } = setup(vi.fn());
  const chapters = makeChapters(4);
  const batch = vi
    .fn<NonNullable<ChapterAnalyzer['analyzeBatch']>>()
    .mockResolvedValueOnce([
      neutralAnalysis(chapters[0]),
      undefined,
      neutralAnalysis(chapters[2]),
      neutralAnalysis(chapters[3]),
    ])
    .mockImplementation(async (inputs) =>
      inputs.map((i) => neutralAnalysis(i.chapter)),
    );
  analyzer.analyzeBatch = batch;
  await db.chapters.bulkPut(chapters);
  await make().enqueue(chapters, 0, settings.model);
  await make().step(settings);
  expect(await db.analyses.count()).toBe(3);
  expect(
    (await db.queue.get(cacheKey('h1', settings.model)))?.validationFailures,
  ).toBe(0);
  advance(61000);
  await make().enqueue(chapters, 0, settings.model);
  await make().step(settings);
  expect(batch.mock.calls[1][0].map((i) => i.chapter.index)).toEqual([1]);
  expect(await db.analyses.count()).toBe(4);
});
test.each([
  new InvalidAnalysis(),
  Object.assign(new Error('timed out'), { name: 'TimeoutError' }),
])(
  'N3: failed packet is split before another request or validation penalty',
  async (error) => {
    const { db, make, settings, analyzer, advance } = setup(vi.fn());
    const chapters = makeChapters(3);
    const batch = vi
      .fn<NonNullable<ChapterAnalyzer['analyzeBatch']>>()
      .mockRejectedValueOnce(error)
      .mockImplementation(async (inputs) =>
        inputs.map((i) => neutralAnalysis(i.chapter)),
      );
    analyzer.analyzeBatch = batch;
    await db.chapters.bulkPut(chapters);
    await make().enqueue(chapters, 0, settings.model);
    await make().step(settings);
    expect(
      (await db.queue.toArray()).every(
        (j) => j.retrySingle && j.validationFailures === 0,
      ),
    ).toBe(true);
    advance(61000);
    await make().step(settings);
    advance(61000);
    await make().step(settings);
    expect(
      batch.mock.calls.map(([inputs]) => inputs.map((i) => i.chapter.index)),
    ).toEqual([[0, 1, 2], [0], [1]]);
  },
);
test('N6: content 400 splits once, blocks only the rejected single section, and continues', async () => {
  const { db, make, settings, analyzer, advance } = setup(vi.fn());
  const chapters = makeChapters(3);
  const batch = vi
    .fn<NonNullable<ChapterAnalyzer['analyzeBatch']>>()
    .mockRejectedValueOnce({ status: 400, message: 'Unsupported content' })
    .mockRejectedValueOnce({ status: 400, message: 'Unsupported content' })
    .mockImplementation(async (inputs) =>
      inputs.map((i) => neutralAnalysis(i.chapter)),
    );
  analyzer.analyzeBatch = batch;
  await db.chapters.bulkPut(chapters);
  await make().enqueue(chapters, 0, settings.model);
  await make().step(settings);
  expect(
    await db.settings.get(`analysisPause:${settings.model}`),
  ).toBeUndefined();
  advance(61000);
  await make().step(settings);
  advance(61000);
  await make().step(settings);
  expect(
    batch.mock.calls.map(([inputs]) => inputs.map((i) => i.chapter.index)),
  ).toEqual([[0, 1, 2], [0], [1]]);
  expect((await db.queue.get(cacheKey('h0', settings.model)))?.status).toBe(
    'blocked',
  );
  expect(await db.analyses.get(cacheKey('h1', settings.model))).toBeDefined();
  await make().reanalyze(chapters[0], settings.model);
  expect((await db.queue.get(cacheKey('h0', settings.model)))?.status).toBe(
    'pending',
  );
});

test('R2: retrySingle head cannot absorb fresh unmarked neighbours', async () => {
  const { db, make, settings, analyzer, advance } = setup(vi.fn());
  const chapters = makeChapters(3);
  const batch = vi
    .fn<NonNullable<ChapterAnalyzer['analyzeBatch']>>()
    .mockResolvedValue([undefined]);
  analyzer.analyzeBatch = batch;
  await db.chapters.bulkPut(chapters);
  await make().enqueue(chapters.slice(0, 1), 0, settings.model);
  await make().step(settings);
  await make().enqueue(chapters, 0, settings.model);
  advance(61000);
  await make().step(settings);
  expect(
    batch.mock.calls.map(([inputs]) => inputs.map((i) => i.chapter.index)),
  ).toEqual([[0], [0]]);
  expect(
    (await db.queue.get(cacheKey('h0', settings.model)))?.validationFailures,
  ).toBe(2);
  expect(
    (await db.queue.get(cacheKey('h1', settings.model)))?.retrySingle,
  ).toBeUndefined();
});
test('R3: persistent timeout backs off only its section, allows neighbours, then stops after three singleton failures', async () => {
  const { db, make, settings, analyzer, advance } = setup(vi.fn());
  const chapters = makeChapters(3);
  const batch = vi
    .fn<NonNullable<ChapterAnalyzer['analyzeBatch']>>()
    .mockImplementation(async (inputs) => {
      if (inputs.some((i) => i.chapter.index === 0))
        throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
      return inputs.map((i) => neutralAnalysis(i.chapter));
    });
  analyzer.analyzeBatch = batch;
  await db.chapters.bulkPut(chapters);
  await make().enqueue(chapters, 0, settings.model);
  await make().step(settings);
  advance(31000);
  await make().step(settings);
  advance(13000);
  await make().step(settings);
  advance(13000);
  await make().step(settings);
  expect(
    batch.mock.calls.map(([inputs]) => inputs.map((i) => i.chapter.index)),
  ).toEqual([[0, 1, 2], [0], [1], [2]]);
  expect(await db.analyses.count()).toBe(2);
  advance(120000);
  await make().step(settings);
  advance(240000);
  await make().enqueue(chapters, 0, settings.model);
  await make().step(settings);
  const blocked = await db.queue.get(cacheKey('h0', settings.model));
  expect(blocked?.status).toBe('blocked');
  expect(blocked?.transportFailures).toBe(3);
  expect(blocked?.failure).toContain('3');
  advance(86400000);
  await make().enqueue(chapters, 0, settings.model);
  await make().step(settings);
  expect(batch).toHaveBeenCalledTimes(6);
  await make().reanalyze(chapters[0], settings.model);
  await make().step(settings);
  expect(batch).toHaveBeenCalledTimes(7);
  expect(
    (await db.queue.get(cacheKey('h0', settings.model)))?.transportFailures,
  ).toBe(1);
});
test('R4: two consecutive identical non-key 400s pause across reload and recover after configuration change', async () => {
  const { db, make, settings, analyzer, advance } = setup(vi.fn());
  const chapters = makeChapters(4);
  const batch = vi
    .fn<NonNullable<ChapterAnalyzer['analyzeBatch']>>()
    .mockRejectedValue({ status: 400, message: 'Response schema unsupported' });
  analyzer.analyzeBatch = batch;
  await db.chapters.bulkPut(chapters);
  await make().enqueue(chapters, 0, settings.model);
  await make().step(settings);
  advance(13000);
  await make().step(settings);
  advance(13000);
  await make().step(settings);
  expect(
    await db.settings.get(`analysisPause:${settings.model}`),
  ).toBeDefined();
  expect(String((await db.settings.get('analysisStatus'))?.value)).toContain(
    'два одинаковых',
  );
  for (let i = 0; i < 4; i++) {
    advance(86400000);
    await make().step(settings);
  }
  expect(batch).toHaveBeenCalledTimes(3);
  expect((await db.queue.get(cacheKey('h0', settings.model)))?.status).toBe(
    'pending',
  );
  batch.mockImplementation(async (inputs) =>
    inputs.map((i) => neutralAnalysis(i.chapter)),
  );
  await make().step({ ...settings, batchTokens: 50000 });
  expect(batch).toHaveBeenCalledTimes(4);
  expect(await db.analyses.get(cacheKey('h0', settings.model))).toBeDefined();
  expect(
    await db.settings.get(`analysisRejections:${settings.model}`),
  ).toBeUndefined();
});
test('R4: different errors and an intervening success reset the consecutive-error detector', async () => {
  const { db, make, settings, analyzer, advance } = setup(vi.fn());
  const chapters = makeChapters(5);
  const batch = vi
    .fn<NonNullable<ChapterAnalyzer['analyzeBatch']>>()
    .mockRejectedValueOnce({ status: 400, message: 'A' })
    .mockRejectedValueOnce({ status: 400, message: 'B' })
    .mockImplementationOnce(async (inputs) =>
      inputs.map((i) => neutralAnalysis(i.chapter)),
    )
    .mockRejectedValueOnce({ status: 400, message: 'B' });
  analyzer.analyzeBatch = batch;
  await db.chapters.bulkPut(chapters);
  await make().enqueue(chapters, 0, settings.model);
  for (let i = 0; i < 4; i++) {
    await make().step(settings);
    advance(13000);
  }
  expect(batch).toHaveBeenCalledTimes(4);
  expect(
    await db.settings.get(`analysisPause:${settings.model}`),
  ).toBeUndefined();
});

test.each([
  { status: 503, message: 'Overloaded' },
  new TypeError('Failed to fetch'),
])(
  'S1: an hour of provider outage preserves the daily budget and sections',
  async (error) => {
    const { db, make, settings, analyzer, advance } = setup(vi.fn());
    const chapters = makeChapters(30);
    const batch = vi
      .fn<NonNullable<ChapterAnalyzer['analyzeBatch']>>()
      .mockRejectedValue(error);
    analyzer.analyzeBatch = batch;
    await db.chapters.bulkPut(chapters);
    await make().enqueue(chapters, 0, settings.model);
    for (let tick = 0; tick < 1800; tick++) {
      await make().step(settings);
      advance(2000);
      // Navigation and reload cannot evade the model-wide backoff.
      if (tick === 300) await make().enqueue(chapters, 8, settings.model);
    }
    expect(batch.mock.calls.length).toBeGreaterThan(1);
    expect(batch.mock.calls.length).toBeLessThanOrEqual(7);
    expect(
      (await db.queue.toArray()).every(
        (j) => j.status === 'pending' && !j.transportFailures && !j.retrySingle,
      ),
    ).toBe(true);
    expect(await db.analyses.count()).toBe(0);
    const usage = (await db.settings.get(`usage:${settings.model}`))
      ?.value as unknown[];
    expect(usage).toHaveLength(batch.mock.calls.length);
    batch.mockImplementation(async (inputs) =>
      inputs.map((i) => neutralAnalysis(i.chapter)),
    );
    advance(3600000);
    await make().step(settings);
    expect(await db.analyses.count()).toBe(8);
    // A new outage after recovery starts at 30 seconds, not the old hour-long backoff.
    batch.mockRejectedValue(error);
    advance(13000);
    await make().step(settings);
    const callsAfterNewFailure = batch.mock.calls.length;
    advance(29000);
    await make().step(settings);
    expect(batch).toHaveBeenCalledTimes(callsAfterNewFailure);
    advance(1000);
    await make().step(settings);
    expect(batch).toHaveBeenCalledTimes(callsAfterNewFailure + 1);
  },
);

test('S3: a timeout between content rejections breaks the systematic-error streak', async () => {
  const { db, make, settings, analyzer, advance } = setup(vi.fn());
  const chapters = makeChapters(3);
  const batch = vi
    .fn<NonNullable<ChapterAnalyzer['analyzeBatch']>>()
    .mockRejectedValueOnce({ status: 400, message: 'Unsupported content' })
    .mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
    .mockRejectedValueOnce({ status: 400, message: 'Unsupported content' });
  analyzer.analyzeBatch = batch;
  await db.chapters.bulkPut(chapters);
  await make().enqueue(chapters, 0, settings.model);
  for (let i = 0; i < 3; i++) {
    await make().step({ ...settings, batchTokens: 5000 });
    advance(13000);
  }
  expect(
    batch.mock.calls.map(([inputs]) => inputs.map((i) => i.chapter.index)),
  ).toEqual([[0], [1], [2]]);
  expect(
    await db.settings.get(`analysisPause:${settings.model}`),
  ).toBeUndefined();
  expect((await db.queue.get(cacheKey('h2', settings.model)))?.status).toBe(
    'blocked',
  );
});
