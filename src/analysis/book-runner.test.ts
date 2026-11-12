import { test, expect, vi, afterEach } from 'vitest';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Chapter } from '../core/model';
import { neutralAnalysis } from './schema';
const mock = vi.hoisted(() => ({ calls: vi.fn(), parse: vi.fn() }));
vi.mock('../import/parser', () => ({ parseBook: mock.parse }));
vi.mock('./analyzer', async (original) => {
  const actual = await original<typeof import('./analyzer')>();
  return {
    ...actual,
    GeminiAnalyzer: class {
      analyzeBatch = mock.calls;
    },
  };
});
import { choosePacket, runBook, normalizeSectionIds } from './book-runner';
const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  dirs.length = 0;
  vi.clearAllMocks();
});
const chapters = Array.from(
  { length: 8 },
  (_, index) =>
    ({
      id: 'c' + index,
      bookId: 'b',
      index,
      hash: 'h' + index,
      title: '',
      href: '',
      paragraphs: ['hello world Линь'],
      wordCount: 2,
    }) satisfies Chapter,
);
test('packets honor consecutive ordering, singleton retries and token limits', () => {
  expect(choosePacket(chapters, new Set(), 6, 100000)).toHaveLength(6);
  expect(choosePacket(chapters, new Set([0]), 6, 100000)).toHaveLength(1);
  expect(choosePacket(chapters, new Set([2]), 6, 100000)).toHaveLength(2);
  expect(
    choosePacket([chapters[0], chapters[2]], new Set(), 6, 100000),
  ).toHaveLength(1);
  expect(choosePacket(chapters, new Set(), 6, 5000)).toHaveLength(1);
});
test('hard budget persists across restart, cache resumes with rolling context, partial exports are valid', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'soundreader-run-'));
  dirs.push(dir);
  mock.parse.mockResolvedValue({ hash: 'book', chapters });
  mock.calls.mockImplementation(async (inputs) =>
    inputs.map(({ chapter }: { chapter: Chapter }) => {
      const a = neutralAnalysis(chapter);
      a.entities = [{ kind: 'character', name: 'Линь' }];
      return a;
    }),
  );
  const options = {
    book: 'package.json',
    from: '1',
    to: '8',
    out: dir,
    key: 'test',
    budget: '1',
    'packet-size': '6',
    'token-budget': '100000',
    rpm: '100000',
    rpd: '500',
    tpm: '250000',
  };
  await expect(runBook(options)).rejects.toThrow('Hard request budget');
  expect(mock.calls).toHaveBeenCalledTimes(1);
  expect(
    JSON.parse(await readFile(join(dir, 'analysis-001-008.json'), 'utf8'))
      .sections,
  ).toHaveLength(6);
  await expect(runBook(options)).rejects.toThrow('Hard request budget');
  expect(mock.calls).toHaveBeenCalledTimes(1);
  await runBook({ ...options, budget: '2' });
  expect(mock.calls).toHaveBeenCalledTimes(2);
  expect(
    mock.calls.mock.calls[1][0].map(
      (r: { chapter: Chapter }) => r.chapter.index,
    ),
  ).toEqual([6, 7]);
  expect(mock.calls.mock.calls[1][0][0].context.entities).toEqual([
    { kind: 'character', name: 'Линь' },
  ]);
  const log = JSON.parse(await readFile(join(dir, 'run-log.json'), 'utf8'));
  expect(log.requestsUsed).toBe(2);
  const output = JSON.parse(
    await readFile(join(dir, 'analysis-001-008.json'), 'utf8'),
  );
  expect(output.sections).toHaveLength(8);
  expect(output.sections[7].analysis.scenes[0].scene_id).toBe(
    'section_8_scene_0',
  );
  expect(JSON.stringify(output)).not.toContain('hello world');
  await writeFile(
    join(dir, 'review.json'),
    JSON.stringify({ '2': 'No insects are described.' }),
  );
  await runBook({
    ...options,
    'review-notes': join(dir, 'review.json'),
    budget: '3',
    sections: '2',
    reanalyze: true,
  });
  expect(mock.calls).toHaveBeenCalledTimes(3);
  expect(mock.calls.mock.calls[2][0][0].reviewNotes).toBe(
    'No insects are described.',
  );
  expect(
    JSON.parse(await readFile(join(dir, 'run-log.json'), 'utf8')).requests[2]
      .editorialReview,
  ).toEqual({ '2': 'No insects are described.' });
  expect(
    mock.calls.mock.calls[2][0].map(
      (r: { chapter: Chapter }) => r.chapter.index,
    ),
  ).toEqual([1]);
  expect(
    JSON.parse(await readFile(join(dir, 'analysis-001-008.json'), 'utf8'))
      .sections,
  ).toHaveLength(8);
  expect(
    JSON.parse(await readFile(join(dir, 'run-log.json'), 'utf8')).requestsUsed,
  ).toBe(3);
});
test('provider outage reserves one request, preserves sections and persists model cooldown', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'soundreader-outage-'));
  dirs.push(dir);
  mock.parse.mockResolvedValue({ hash: 'book', chapters });
  mock.calls.mockRejectedValue({ status: 503, message: 'Upstream timed out' });
  await expect(
    runBook({
      book: 'package.json',
      from: '1',
      to: '8',
      out: dir,
      key: 'test',
      budget: '1',
      'packet-size': '6',
      'token-budget': '100000',
      rpm: '5',
      rpd: '500',
      tpm: '250000',
    }),
  ).rejects.toThrow('Hard request budget');
  const state = JSON.parse(await readFile(join(dir, 'run-state.json'), 'utf8'));
  expect(state.cooldown).toBeGreaterThan(state.requests[0].at + 29000);
  expect(
    Object.values(state.jobs).every(
      (j) => (j as { failures: number }).failures === 0,
    ),
  ).toBe(true);
  expect(state.completed).toEqual({});
});

test('export scene IDs identify the actual section independently of packet-local IDs', () => {
  const a = neutralAnalysis(chapters[0]);
  a.scenes[0].scene_id = 'section_3_scene_0';
  a.scenes.push({ ...a.scenes[0], scene_id: 'section_3_scene_1' });
  const result = normalizeSectionIds(a, 12);
  expect(result.scenes.map((s) => s.scene_id)).toEqual([
    'section_12_scene_0',
    'section_12_scene_1',
  ]);
  expect(a.scenes[0].scene_id).toBe('section_3_scene_0');
});
