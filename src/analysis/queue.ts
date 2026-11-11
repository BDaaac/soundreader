import { db, repository, type Database } from '../storage/repository';
import type { Chapter } from '../core/model';
import {
  cacheKey,
  estimatedTokens,
  GeminiAnalyzer,
  InvalidAnalysis,
  type ChapterAnalyzer,
} from './analyzer';
import { neutralAnalysis, type Analysis } from './schema';
export interface AnalysisSettings {
  apiKey: string;
  model: string;
  enabled: boolean;
  consent: boolean;
  rpm: number;
  tpm: number;
  rpd: number;
}
export const defaultAnalysisSettings: AnalysisSettings = {
  apiKey: '',
  model: 'gemini-3.8-flash',
  enabled: false,
  consent: false,
  rpm: 5,
  tpm: 250000,
  rpd: 20,
};
export const priority = (chapter: number, current: number) =>
  chapter === current
    ? 0
    : chapter === current + 1
      ? 1
      : chapter === current + 2
        ? 2
        : 3 + chapter;
export const backoff = (attempt: number, retryAfterMs = 0) =>
  Math.max(retryAfterMs, Math.min(3600000, 30000 * 2 ** Math.min(attempt, 7)));
export interface Usage {
  at: number;
  tokens: number;
}
export function retryAfter(error: unknown, now: number): number {
  if (typeof error !== 'object' || error === null) return 0;
  const obj = error as {
    headers?: Headers | Record<string, string>;
    response?: { headers?: Headers };
  };
  const headers = obj.headers ?? obj.response?.headers;
  const value =
    headers instanceof Headers
      ? headers.get('retry-after')
      : headers?.['retry-after'];
  if (!value) return 0;
  const seconds = Number(value);
  return Number.isFinite(seconds)
    ? Math.max(0, seconds * 1000)
    : Math.max(0, Date.parse(value) - now) || 0;
}
export function nextAllowed(
  usage: Usage[],
  tokens: number,
  settings: Pick<AnalysisSettings, 'rpm' | 'tpm' | 'rpd'>,
  now: number,
) {
  const day = usage
    .filter((u) => now - u.at < 86400000)
    .sort((a, b) => a.at - b.at);
  const minute = day.filter((u) => now - u.at < 60000);
  let due = now;
  if (day.length)
    due = Math.max(due, day[day.length - 1].at + 60000 / settings.rpm);
  if (day.length >= settings.rpd)
    due = Math.max(due, day[day.length - settings.rpd].at + 86400000);
  if (minute.length >= settings.rpm)
    due = Math.max(due, minute[minute.length - settings.rpm].at + 60000);
  let sum = minute.reduce((n, u) => n + u.tokens, 0);
  for (const u of minute) {
    if (sum + tokens <= settings.tpm) break;
    sum -= u.tokens;
    due = Math.max(due, u.at + 60000);
  }
  return due;
}
export class AnalysisQueue {
  private busy = false;
  constructor(
    private database: Database = db,
    private makeAnalyzer: (key: string, model: string) => ChapterAnalyzer = (
      k,
      m,
    ) => new GeminiAnalyzer(k, m),
    private now = () => Date.now(),
  ) {}
  async enqueue(chapters: Chapter[], current: number, model: string) {
    await this.database.transaction('rw', this.database.queue, async () => {
      const activeBook = chapters[0]?.bookId;
      await this.database.queue
        .where('status')
        .equals('pending')
        .and((j) => j.bookId !== activeBook && j.priority < 100000)
        .modify((j) => {
          j.priority += 100000;
        });
      for (const c of chapters) {
        if (!c.paragraphs.length) continue;
        const key = cacheKey(c.hash, model);
        const old = await this.database.queue.get(key);
        if (old)
          await this.database.queue.update(key, {
            priority: priority(c.index, current),
            chapterId: c.id,
            bookId: c.bookId,
          });
        else
          await this.database.queue.add({
            key,
            chapterId: c.id,
            bookId: c.bookId,
            priority: priority(c.index, current),
            attempts: 0,
            validationFailures: 0,
            due: 0,
            model,
            status: 'pending',
          });
      }
    });
  }
  async step(settings: AnalysisSettings, signal?: AbortSignal) {
    if (
      this.busy ||
      !settings.enabled ||
      !settings.consent ||
      !settings.apiKey ||
      signal?.aborted
    )
      return;
    this.busy = true;
    try {
      await this.run(settings, signal);
    } finally {
      this.busy = false;
    }
  }
  private async run(settings: AnalysisSettings, signal?: AbortSignal) {
    const now = this.now();
    const cooldownKey = `cooldown:${settings.model}`;
    const cooldown = Number(
      (await this.database.settings.get(cooldownKey))?.value ?? 0,
    );
    if (now < cooldown) return;
    const jobs = (
      await this.database.queue.where('status').equals('pending').toArray()
    )
      .filter((j) => j.model === settings.model && j.due <= now)
      .sort((a, b) => a.priority - b.priority);
    const job = jobs[0];
    if (!job) return;
    const cached = await this.database.analyses.get(job.key);
    if (cached) {
      await this.database.queue.update(job.key, { status: 'done' });
      return;
    }
    const chapter = await this.database.chapters.get(job.chapterId);
    if (!chapter) {
      await this.database.queue.delete(job.key);
      return;
    }
    const budgetKey = `usage:${settings.model}`;
    const usage = (
      ((await this.database.settings.get(budgetKey))?.value as Usage[]) ?? []
    ).filter((u) => now - u.at < 86400000);
    const tokens = estimatedTokens(chapter);
    if (tokens > settings.tpm) {
      await this.database.settings.put({
        key: 'analysisStatus',
        value:
          'Глава превышает лимит токенов за минуту. Увеличьте TPM в настройках до лимита вашего проекта.',
      });
      await this.database.queue.update(job.key, { due: now + 60000 });
      return;
    }
    const due = nextAllowed(usage, tokens, settings, now);
    if (due > now) {
      await this.database.queue.update(job.key, { due });
      await this.database.settings.put({
        key: 'analysisStatus',
        value: `Пауза до ${new Date(due).toLocaleTimeString('ru')}: лимит запросов.`,
      });
      return;
    }
    // Reserve before the request, so reloads and failures still count against quotas.
    await this.database.settings.put({
      key: budgetKey,
      value: [...usage, { at: now, tokens }],
    });
    await this.database.queue.update(job.key, { due: now + 120000 });
    try {
      await this.database.settings.put({
        key: 'analysisStatus',
        value: 'Анализируем главу…',
      });
      const analyzer = this.makeAnalyzer(settings.apiKey, settings.model);
      const data = await analyzer.analyze(
        { chapter, book: { language: 'ru' } },
        signal,
      );
      if (signal?.aborted) return;
      await this.finish(job.key, chapter, data, 'gemini');
    } catch (e) {
      if (signal?.aborted) return;
      const status =
        typeof e === 'object' && e !== null && 'status' in e
          ? Number(e.status)
          : 0;
      if (status === 401 || status === 403 || status === 404) {
        await this.database.settings.put({
          key: 'analysisStatus',
          value:
            'Проверьте API-ключ, доступ к модели и идентификатор модели в настройках.',
        });
        await this.database.queue.update(job.key, { due: now + 60000 });
        await this.database.settings.put({
          key: cooldownKey,
          value: now + 60000,
        });
        return;
      }
      if (e instanceof InvalidAnalysis || status === 400) {
        const failures = job.validationFailures + 1;
        if (failures >= 2) {
          await this.finish(
            job.key,
            chapter,
            neutralAnalysis(chapter),
            'heuristic',
          );
          return;
        }
        await this.database.queue.update(job.key, {
          validationFailures: failures,
          due: now + 60000,
        });
      } else {
        const retryAt = now + backoff(job.attempts, retryAfter(e, now));
        await this.database.queue.update(job.key, {
          attempts: job.attempts + 1,
          due: retryAt,
        });
        await this.database.settings.put({ key: cooldownKey, value: retryAt });
      }
      await this.database.settings.put({
        key: 'analysisStatus',
        value:
          status === 429
            ? 'Лимит Google: очередь продолжится автоматически.'
            : 'Анализ временно недоступен. Повтор запланирован.',
      });
    }
  }
  private async finish(
    key: string,
    chapter: Chapter,
    data: Analysis,
    source: string,
  ) {
    await this.database.transaction(
      'rw',
      this.database.analyses,
      this.database.scenes,
      this.database.queue,
      this.database.settings,
      async () => {
        await this.database.analyses.put({
          key,
          data,
          source,
          createdAt: this.now(),
        });
        await this.database.scenes.bulkPut(
          data.scenes.map((s) => ({
            id: `${key}:${s.scene_id}`,
            bookId: chapter.bookId,
            chapterId: chapter.id,
            data: s,
          })),
        );
        await this.database.queue.update(key, { status: 'done' });
        await this.database.settings.put({
          key: 'analysisStatus',
          value:
            source === 'heuristic'
              ? 'После двух некорректных ответов сохранён нейтральный профиль.'
              : 'Глава проанализирована.',
        });
      },
    );
  }
}
export const queue = new AnalysisQueue();
export async function readAnalysisSettings() {
  const settings = await repository.setting(
    'analysis',
    defaultAnalysisSettings,
  );
  return {
    ...defaultAnalysisSettings,
    ...settings,
    apiKey:
      settings.apiKey ||
      (import.meta.env.DEV ? (import.meta.env.VITE_GEMINI_API_KEY ?? '') : ''),
  };
}
export function startQueue() {
  const controller = new AbortController();
  const tick = async () => {
    if (!navigator.onLine) return;
    const run = async () => {
      await queue.step(await readAnalysisSettings(), controller.signal);
    };
    try {
      if (navigator.locks)
        await navigator.locks.request(
          'soundreader-analysis',
          { ifAvailable: true },
          async (lock) => {
            if (lock) await run();
          },
        );
      else await run();
    } catch {
      await repository.setSetting(
        'analysisStatus',
        'Ошибка локального хранилища очереди.',
      );
    }
  };
  const timer = setInterval(() => void tick(), 2000);
  void tick();
  return () => {
    clearInterval(timer);
    controller.abort();
  };
}
