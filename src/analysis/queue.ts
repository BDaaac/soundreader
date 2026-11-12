import { db, repository, type Database } from '../storage/repository';
import { rollingContext, groundedReference } from './prompt';
import { hash } from '../core/text';
import type { Chapter } from '../core/model';
import {
  cacheKey,
  estimatedTokens,
  GeminiAnalyzer,
  InvalidAnalysis,
  packetTimeout,
  type ChapterAnalyzer,
} from './analyzer';
import { type Analysis } from './schema';
export interface AnalysisSettings {
  apiKey: string;
  model: string;
  bulkModel?: string;
  batchTokens?: number;
  enabled: boolean;
  consent: boolean;
  rpm: number;
  tpm: number;
  rpd: number;
}
export const defaultAnalysisSettings: AnalysisSettings = {
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  bulkModel: 'gemini-3.5-flash-lite',
  batchTokens: 100000,
  enabled: false,
  consent: false,
  rpm: 5,
  tpm: 250000,
  rpd: 500,
};
export const analysisModel = (s: AnalysisSettings) => s.bulkModel || s.model;
export const priority = (chapter: number, current: number) =>
  chapter >= current ? chapter - current : 100000 + current - chapter;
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
    message?: string;
    error?: { details?: { retryDelay?: string }[] };
    details?: { retryDelay?: string }[];
  };
  const headers = obj.headers ?? obj.response?.headers;
  const value =
    headers instanceof Headers
      ? headers.get('retry-after')
      : headers?.['retry-after'];
  if (!value) {
    const delay =
      (obj.error?.details ?? obj.details)?.find((d) => d.retryDelay)
        ?.retryDelay ??
      obj.message?.match(/"retryDelay"\s*:\s*"([\d.]+s)"/)?.[1];
    return delay && /^[\d.]+s$/.test(delay)
      ? Number(delay.slice(0, -1)) * 1000
      : 0;
  }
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
      const rows = await this.database.queue.toArray();
      const before = new Map(rows.map((j) => [j.key, JSON.stringify(j)]));
      const indices = new Map(chapters.map((c) => [c.id, c.index]));
      const jobs = new Map(rows.map((j) => [j.key, j]));
      for (const row of rows)
        if (
          (row.bookId !== activeBook ||
            (indices.get(row.chapterId) ?? Infinity) < current) &&
          row.priority < 100000
        )
          row.priority += 100000;
      for (const c of chapters) {
        if (!c.paragraphs.length || c.index < current) continue;
        const key = cacheKey(c.hash, model),
          old = jobs.get(key);
        jobs.set(key, {
          key,
          chapterId: c.id,
          bookId: c.bookId,
          priority: priority(c.index, current),
          attempts: old?.attempts ?? 0,
          validationFailures: old?.validationFailures ?? 0,
          due: old?.due ?? 0,
          model,
          status: old?.status ?? 'pending',
          retrySingle: old?.retrySingle,
          transportFailures: old?.transportFailures,
          failure: old?.failure,
        });
      }
      const changed = [...jobs.values()].filter(
        (j) => before.get(j.key) !== JSON.stringify(j),
      );
      if (changed.length) await this.database.queue.bulkPut(changed);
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
      await this.run({ ...settings, model: analysisModel(settings) }, signal);
    } finally {
      this.busy = false;
    }
  }
  private async run(settings: AnalysisSettings, signal?: AbortSignal) {
    const now = this.now();
    const config = await hash(
      JSON.stringify([settings.apiKey, settings.model, settings.batchTokens]),
    );
    const rejectionKey = `analysisRejections:${settings.model}`;
    const pauseKey = `analysisPause:${settings.model}`;
    if ((await this.database.settings.get(pauseKey))?.value === config) return;
    const outageKey = `outageAttempts:${settings.model}`;
    const cooldownKey = `cooldown:${settings.model}`;
    const cooldown = Number(
      (await this.database.settings.get(cooldownKey))?.value ?? 0,
    );
    if (now < cooldown) return;
    const jobs = (
      await this.database.queue.where('status').equals('pending').toArray()
    )
      .filter(
        (j) =>
          j.model === settings.model && j.due <= now && j.priority < 100000,
      )
      .sort((a, b) => a.priority - b.priority);
    const job = jobs[0];
    if (!job) return;
    const cached = await this.database.analyses.get(job.key);
    if (cached?.source === 'gemini') {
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
    const analyzer = this.makeAnalyzer(settings.apiKey, settings.model);
    const batch = [{ job, chapter }];
    let tokens = estimatedTokens(chapter);
    const limit = Math.min(
      settings.batchTokens ?? 100000,
      settings.tpm,
      analyzer.capabilities.maxInputTokens,
    );
    if (analyzer.analyzeBatch && !job.retrySingle)
      for (const next of jobs.slice(1)) {
        const last = batch[batch.length - 1];
        if (
          next.retrySingle ||
          next.bookId !== job.bookId ||
          next.priority !== last.job.priority + 1 ||
          batch.length >= 8
        )
          break;
        const c = await this.database.chapters.get(next.chapterId);
        if (
          !c ||
          c.index !== last.chapter.index + 1 ||
          (await this.database.analyses.get(next.key))?.source === 'gemini'
        )
          break;
        if (tokens + estimatedTokens(c) > limit) break;
        batch.push({ job: next, chapter: c });
        tokens += estimatedTokens(c);
      }
    if (tokens > limit) {
      await this.database.settings.put({
        key: 'analysisStatus',
        value:
          'Раздел превышает бюджет пакета или TPM. Увеличьте бюджет в пределах квоты проекта.',
      });
      await this.database.queue.update(job.key, { due: now + 60000 });
      return;
    }
    const due = nextAllowed(usage, tokens, settings, now);
    if (due > now) {
      await this.database.settings.put({ key: cooldownKey, value: due });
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
    for (const item of batch)
      await this.database.queue.update(item.job.key, {
        due: now + packetTimeout(batch.length) + 30000,
      });
    try {
      await this.database.settings.put({
        key: 'analysisStatus',
        value: 'Анализируем главу…',
      });
      const priorChapters = (
        await this.database.chapters
          .where('bookId')
          .equals(chapter.bookId)
          .toArray()
      )
        .filter((c) => c.index < chapter.index)
        .sort((a, b) => a.index - b.index);
      const prior = await this.database.analyses.bulkGet(
        priorChapters.map((c) => cacheKey(c.hash, settings.model)),
      );
      const context = rollingContext(
        prior
          .map((r, i) =>
            r?.source === 'gemini'
              ? groundedReference(
                  r.data as Analysis,
                  priorChapters[i].paragraphs,
                )
              : undefined,
          )
          .filter((a): a is Analysis => Boolean(a)),
      );
      const inputs = batch.map(({ chapter }) => ({
        chapter,
        book: { language: 'ru' },
        context,
      }));
      const results = analyzer.analyzeBatch
        ? await analyzer.analyzeBatch(inputs, signal)
        : [await analyzer.analyze(inputs[0], signal)];
      if (signal?.aborted) return;
      await this.database.settings.delete(rejectionKey);
      await this.database.settings.delete(outageKey);
      for (const [i, item] of batch.entries()) {
        const result = results[i];
        if (result)
          await this.finish(item.job.key, item.chapter, result, 'gemini');
        else await this.invalidSection(item.job, batch.length, this.now());
      }
      if (results.some((r) => !r) || results.length < batch.length)
        await this.database.settings.put({
          key: 'analysisStatus',
          value:
            'Часть разделов сохранена. Некорректные разделы будут повторены отдельно.',
        });
    } catch (e) {
      if (signal?.aborted) return;
      const status =
        typeof e === 'object' && e !== null && 'status' in e
          ? Number(e.status)
          : 0;
      if (status !== 400) await this.database.settings.delete(rejectionKey);
      if (
        [401, 403, 404].includes(status) ||
        (status === 400 &&
          /API_KEY_INVALID|API key not valid|invalid api.?key/i.test(
            JSON.stringify(e) + (e instanceof Error ? e.message : ''),
          ))
      ) {
        await this.database.settings.put({
          key: 'analysisStatus',
          value: `Анализ остановлен (HTTP ${status}). Проверьте API-ключ, доступ и имя модели в настройках. Автоповтор отключён до изменения настроек.`,
        });
        await this.database.settings.put({ key: pauseKey, value: config });
        await this.database.settings.put({ key: budgetKey, value: usage });
        for (const item of batch)
          await this.database.queue.update(item.job.key, { due: 0 });
        return;
      }
      if (status === 400) {
        const detail = e as { message?: string; error?: { message?: string } };
        const fingerprint = await hash(
          detail.message ?? detail.error?.message ?? 'HTTP 400',
        );
        const previous = (await this.database.settings.get(rejectionKey))
          ?.value as
          | {
              config: string;
              fingerprint: string;
              count: number;
              keys: string[];
            }
          | undefined;
        const repeated =
          previous?.config === config && previous.fingerprint === fingerprint;
        const keys = [
          ...new Set([
            ...(repeated && batch.length === 1 ? previous.keys : []),
            ...(batch.length === 1 ? [job.key] : []),
          ]),
        ];
        const count = batch.length === 1 ? keys.length : 0;
        await this.database.settings.put({
          key: rejectionKey,
          value: { config, fingerprint, count, keys },
        });
        if (count >= 2) {
          await this.database.settings.put({ key: pauseKey, value: config });
          for (const key of keys)
            await this.database.queue.update(key, {
              status: 'pending',
              due: 0,
              retrySingle: true,
            });
          await this.database.settings.put({
            key: 'analysisStatus',
            value:
              'Анализ остановлен: два одинаковых отказа HTTP 400 подряд. Возможна несовместимость схемы или модели; проверьте модель и уменьшите бюджет пакета в настройках. Автоповтор отключён до изменения настроек.',
          });
          return;
        }
        for (const item of batch)
          await this.database.queue.update(item.job.key, {
            retrySingle: true,
            due: 0,
            status: batch.length > 1 ? 'pending' : 'blocked',
            failure:
              batch.length > 1
                ? undefined
                : 'Раздел отклонён (HTTP 400). Повторите анализ после проверки настроек.',
          });
        await this.database.settings.put({
          key: 'analysisStatus',
          value:
            batch.length > 1
              ? 'Пакет отклонён (HTTP 400). Повторим разделы отдельно; при необходимости уменьшите бюджет пакета.'
              : 'Раздел отклонён (HTTP 400). Проверьте текст и бюджет пакета, затем нажмите «Проанализировать заново». Остальная очередь продолжится.',
        });
        return;
      }
      if (e instanceof InvalidAnalysis) {
        for (const item of batch)
          await this.invalidSection(item.job, batch.length, this.now());
      } else {
        // Only timeouts identify a possibly oversized section; outages affect the model.
        const timeout =
          status === 408 ||
          (status === 0 &&
            e instanceof Error &&
            /timeout|timed out/i.test(e.name + ' ' + e.message));
        const outageAttempts = Number(
          (await this.database.settings.get(outageKey))?.value ?? 0,
        );
        const retryAt =
          this.now() +
          backoff(
            timeout ? job.attempts : outageAttempts,
            retryAfter(e, this.now()),
          );
        if (!timeout)
          await this.database.settings.put({
            key: outageKey,
            value: outageAttempts + 1,
          });
        for (const item of batch)
          await this.database.queue.update(item.job.key, {
            attempts: item.job.attempts + (timeout ? 1 : 0),
            transportFailures:
              (item.job.transportFailures ?? 0) +
              (batch.length === 1 && timeout ? 1 : 0),
            status:
              batch.length === 1 &&
              timeout &&
              (item.job.transportFailures ?? 0) >= 2
                ? 'blocked'
                : 'pending',
            failure:
              batch.length === 1 &&
              timeout &&
              (item.job.transportFailures ?? 0) >= 2
                ? 'Анализ раздела не удался после 3 попыток. Нажмите «Проанализировать заново».'
                : undefined,
            retrySingle: (timeout && batch.length > 1) || item.job.retrySingle,
            due: retryAt,
          });
        if (!timeout)
          await this.database.settings.put({
            key: cooldownKey,
            value: retryAt,
          });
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
  private async invalidSection(
    job: { key: string; validationFailures: number },
    size: number,
    now: number,
  ) {
    await this.database.queue.update(job.key, {
      retrySingle: true,
      validationFailures: job.validationFailures + (size === 1 ? 1 : 0),
      due: now + (size === 1 && job.validationFailures >= 1 ? 86400000 : 60000),
    });
  }
  async reanalyze(chapter: Chapter, model: string) {
    const key = cacheKey(chapter.hash, model);
    await this.database.transaction(
      'rw',
      this.database.analyses,
      this.database.scenes,
      this.database.queue,
      async () => {
        await this.database.analyses.delete(key);
        await this.database.scenes
          .where('chapterId')
          .equals(chapter.id)
          .delete();
        await this.database.queue.put({
          key,
          chapterId: chapter.id,
          bookId: chapter.bookId,
          model,
          priority: 0,
          attempts: 0,
          validationFailures: 0,
          due: 0,
          status: 'pending',
        });
      },
    );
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
