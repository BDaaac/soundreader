import { z } from 'zod';
import {
  readFile,
  writeFile,
  rename,
  mkdir,
  open,
  unlink,
} from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseBook } from '../import/parser';
import {
  GeminiAnalyzer,
  PROMPT_VERSION,
  estimatedTokens,
  type ResponseMetrics,
  InvalidAnalysis,
} from './analyzer';
import { validateAnalysis, type Analysis } from './schema';
import { rollingContext, groundedReference } from './prompt';
import { buildDemand } from '../music/demand';
import { nextAllowed, backoff, retryAfter, type Usage } from './queue';
import type { Chapter } from '../core/model';
import type { AnalysisArchive } from './archive';
export const normalizeSectionIds = (
  analysis: Analysis,
  section: number,
): Analysis => ({
  ...analysis,
  scenes: analysis.scenes.map((scene, index) => ({
    ...scene,
    scene_id: `section_${section}_scene_${index}`,
  })),
});

export class RunError extends Error {
  name = 'RunError';
}
export const choosePacket = (
  ready: Chapter[],
  singles: Set<number>,
  max: number,
  tokens: number,
) => {
  const packet: Chapter[] = [];
  for (const c of ready) {
    if (
      packet.length &&
      (singles.has(packet[0].index) ||
        singles.has(c.index) ||
        c.index !== packet.at(-1)!.index + 1)
    )
      break;
    if (
      packet.length >= max ||
      (packet.length &&
        packet.reduce((n, c) => n + estimatedTokens(c), 0) +
          estimatedTokens(c) >
          tokens)
    )
      break;
    packet.push(c);
  }
  return packet;
};
interface Event {
  at: number;
  sections: number[];
  estimatedTokens: number;
  latencyMs?: number;
  usage?: unknown;
  headers?: Record<string, string>;
  status?: number;
  valid?: number[];
  invalid?: number[];
  error?: string;
  retryAfterMs?: number;
  attempt?: number;
  editorialReview?: Record<string, string>;
}
interface State {
  bookHash: string;
  model: string;
  promptVersion: string;
  startedAt: number;
  updatedAt: number;
  requests: Event[];
  completed: Record<string, Analysis>;
  jobs: Record<
    string,
    { failures: number; due: number; single?: boolean; blocked?: boolean }
  >;
  cooldown: number;
  outageAttempts: number;
  rejection?: { signature: string; section: number };
}
export async function atomicJson(path: string, value: unknown) {
  await writeFile(path + '.tmp', JSON.stringify(value, null, 2), 'utf8');
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(path + '.tmp', path);
      break;
    } catch (e) {
      if (
        attempt >= 5 ||
        !['EPERM', 'EACCES', 'EBUSY'].includes(
          (e as NodeJS.ErrnoException).code ?? '',
        )
      )
        throw e;
      await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
    }
  }
}
function integer(value: unknown, name: string, min = 1, max = 1000000) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new RunError('Invalid ' + name);
  return n;
}
export async function runBook(options: Record<string, unknown>) {
  const out = resolve(String(options.out));
  await mkdir(out, { recursive: true });
  const lockPath = join(out, '.analysis.lock');
  // Exclusive single writer; recover only a dead process's lock.
  try {
    const pid = Number(await readFile(lockPath, 'utf8'));
    try {
      process.kill(pid, 0);
      throw new RunError('Another analyzer owns this output directory.');
    } catch (e) {
      if (e instanceof RunError) throw e;
      if ((e as NodeJS.ErrnoException).code !== 'ESRCH')
        throw new RunError('Cannot verify existing lock.');
    }
    await unlink(lockPath);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  const lock = await open(lockPath, 'wx');
  await lock.writeFile(String(process.pid));
  await lock.close();
  try {
    await execute(options, out);
  } finally {
    await unlink(lockPath);
  }
}
async function execute(options: Record<string, unknown>, out: string) {
  const parsed = await parseBook(
    new Uint8Array(await readFile(String(options.book))),
    'epub',
    'book.epub',
  );
  const from = integer(options.from, 'from'),
    to = integer(options.to, 'to', from, parsed.chapters.length);
  const selection = options.sections
    ? new Set(
        String(options.sections)
          .split(',')
          .map((s) => integer(s, 'section', from, to)),
      )
    : undefined;
  const rangeChapters = parsed.chapters
    .map((c) => ({
      ...c,
      id: parsed.hash + ':' + c.index,
      bookId: parsed.hash,
    }))
    .filter((c) => c.index >= from - 1 && c.index < to);
  const chapters = rangeChapters.filter(
    (c) => !selection || selection.has(c.index + 1),
  );
  if (options.inspect) {
    console.log(
      JSON.stringify(
        chapters.map((c) => ({
          section: c.index + 1,
          title: c.title,
          paragraphs: c.paragraphs.length,
          words: c.wordCount,
        })),
      ),
    );
    return;
  }
  const key = String(options.key ?? '');
  if (!key)
    throw new RunError('VITE_GEMINI_API_KEY is missing from .env.local.');
  const model = 'gemini-3.5-flash-lite',
    budget = integer(options.budget, 'budget', 1, 1000);
  const packetSize = integer(options['packet-size'], 'packet-size', 1, 8);
  const tokenBudget = integer(options['token-budget'], 'token-budget');
  const limits = {
    rpm: integer(options.rpm, 'rpm'),
    rpd: integer(options.rpd, 'rpd'),
    tpm: integer(options.tpm, 'tpm'),
  };
  const reviewNotes = options['review-notes']
    ? z
        .record(z.string(), z.string().max(2000))
        .parse(
          JSON.parse(await readFile(String(options['review-notes']), 'utf8')),
        )
    : {};
  if (options['review-notes'] && !options.reanalyze)
    throw new RunError('Review notes require explicit --reanalyze.');
  const statePath = join(out, 'run-state.json');
  let state: State;
  try {
    state = JSON.parse(await readFile(statePath, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new RunError(
        'Unreadable run-state; refusing to reset request count.',
      );
    state = {
      bookHash: parsed.hash,
      model,
      promptVersion: PROMPT_VERSION,
      startedAt: Date.now(),
      updatedAt: Date.now(),
      requests: [],
      completed: {},
      jobs: {},
      cooldown: 0,
      outageAttempts: 0,
    };
  }
  if (
    state.bookHash !== parsed.hash ||
    state.model !== model ||
    state.promptVersion !== PROMPT_VERSION
  )
    throw new RunError(
      'Cache book/model/prompt differs; use another output directory.',
    );
  for (const c of chapters) {
    if (options.reanalyze) {
      delete state.completed[c.index];
      state.jobs[c.index] = { failures: 0, due: 0 };
    }
    if (state.completed[c.index])
      state.completed[c.index] = validateAnalysis(state.completed[c.index], c);
    state.jobs[c.index] ??= { failures: 0, due: 0 };
  }
  const save = async () => {
    state.updatedAt = Date.now();
    await atomicJson(statePath, state);
    await atomicJson(join(out, 'run-log.json'), {
      model,
      promptVersion: PROMPT_VERSION,
      startedAt: state.startedAt,
      updatedAt: state.updatedAt,
      elapsedSeconds: (state.updatedAt - state.startedAt) / 1000,
      requestsUsed: state.requests.length,
      hardBudget: budget,
      configuredLimits: limits,
      quotaEvidence:
        'Only allowlisted response headers / sanitized error details below are provider evidence; configured 500 RPD is user-supplied, not verified.',
      completed: Object.keys(state.completed).length,
      requests: state.requests,
    });
  };
  let metrics: ResponseMetrics | undefined;
  const analyzer = new GeminiAnalyzer(key, model, (m) => {
    metrics = m;
  });
  const exportResults = async () => {
    const sections = rangeChapters
      .filter((c) => state.completed[c.index])
      .map((c) => ({
        section: c.index + 1,
        chapterHash: c.hash,
        analysis: normalizeSectionIds(
          validateAnalysis(state.completed[c.index], c),
          c.index + 1,
        ),
      }));
    if (!sections.length) return;
    const archive: AnalysisArchive = {
      format: 'soundreader-analysis',
      version: 1,
      bookHash: parsed.hash,
      model,
      promptVersion: PROMPT_VERSION,
      from,
      to,
      sections,
    };
    const label =
      String(from).padStart(3, '0') + '-' + String(to).padStart(3, '0');
    await atomicJson(join(out, 'analysis-' + label + '.json'), archive);
    const demand = buildDemand(
      { id: parsed.hash, title: 'Passivki' },
      sections.map((s) => s.analysis),
    );
    await atomicJson(join(out, 'demand.json'), demand);
    const histogram = (v: Record<string, number>) =>
      Object.entries(v)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => k + ': ' + (v * 100).toFixed(1) + '%')
        .join('; ');
    const summary = [
      '# Анализ первых разделов Passivki',
      '',
      'Готово: ' +
        sections.length +
        ' / ' +
        rangeChapters.length +
        ' разделов. Модель: ' +
        model +
        '.',
      'Запросов: ' +
        state.requests.length +
        '. Время с начала: ' +
        Math.round((Date.now() - state.startedAt) / 1000) +
        ' с.',
      '',
      '## Распределение сцен',
      ...(['cue', 'intensity', 'setting', 'ambient'] as const).map(
        (k) => '- ' + k + ': ' + histogram(demand[k]),
      ),
      '',
      '## Повторяющиеся имена',
      ...demand.leitmotif_candidates.map(
        (e) => '- ' + e.name + ' (' + e.kind + '): ' + e.chapters + ' разделов',
      ),
      '',
      '## Список для поиска музыки',
      ...demand.suggested_palette.slots.map(
        (s) =>
          '- Нужно ' +
          s.count +
          ' треков: ' +
          s.cue +
          ', ' +
          s.setting +
          ', intensity ' +
          s.intensity +
          ' — ' +
          (s.setting === 'eastern_fantasy'
            ? 'гуцинь/эрху/пипа/дицзы, китайские барабаны'
            : 'инструментальная палитра по жанру'),
      ),
      '',
      '## Качество',
      'Все экспортированные разделы проходят строгую проверку схемы и покрытия абзацев. Семантическую вычитку см. в quality-review.json; автоматическая валидность не равна точности музыкальной интерпретации.',
    ];
    await writeFile(join(out, 'summary.md'), summary.join('\n') + '\n', 'utf8');
  };
  await save();
  while (true) {
    const pending = chapters.filter(
      (c) => !state.completed[c.index] && !state.jobs[c.index].blocked,
    );
    if (!pending.length) break;
    if (state.requests.length >= budget) {
      await exportResults();
      throw new RunError('Hard request budget reached; results saved.');
    }
    const now = Date.now();
    const ready = pending.filter((c) => state.jobs[c.index].due <= now);
    const next = Math.max(
      state.cooldown,
      ready.length
        ? now
        : Math.min(...pending.map((c) => state.jobs[c.index].due)),
    );
    if (next > now) {
      console.log(
        JSON.stringify({
          waitingSeconds: Math.ceil((next - now) / 1000),
          completed: Object.keys(state.completed).length,
          requests: state.requests.length,
        }),
      );
      await new Promise((r) => setTimeout(r, Math.min(30000, next - now)));
      continue;
    }
    const singles = new Set(
      pending.filter((c) => state.jobs[c.index].single).map((c) => c.index),
    );
    const packet = choosePacket(
      ready,
      singles,
      packetSize,
      Math.min(tokenBudget, limits.tpm),
    );
    const tokens = packet.reduce((n, c) => n + estimatedTokens(c), 0);
    if (tokens > Math.min(tokenBudget, limits.tpm))
      throw new RunError('One section exceeds the token budget.');
    const usage: Usage[] = state.requests.map((r) => ({
      at: r.at,
      tokens: r.estimatedTokens,
    }));
    const allowed = nextAllowed(usage, tokens, limits, now);
    if (allowed > now) {
      state.cooldown = allowed;
      await save();
      if (allowed - now > 3600000) {
        await exportResults();
        throw new RunError('Daily quota pause persisted; resume later.');
      }
      continue;
    }
    const event: Event = {
      at: now,
      sections: packet.map((c) => c.index + 1),
      estimatedTokens: tokens,
      ...(options['review-notes']
        ? {
            editorialReview: Object.fromEntries(
              packet
                .filter((c) => reviewNotes[c.index + 1])
                .map((c) => [String(c.index + 1), reviewNotes[c.index + 1]]),
            ),
          }
        : {}),
    };
    state.requests.push(event);
    metrics = undefined;
    await save(); // Reserve before any network action, including a crash.
    const previous = Object.entries(state.completed)
      .filter(([index]) => Number(index) < packet[0].index)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([index, a]) =>
        groundedReference(a, parsed.chapters[Number(index)].paragraphs),
      );
    const context = rollingContext(previous);
    console.log(
      JSON.stringify({
        request: state.requests.length,
        sections: event.sections,
        contextEntities: context.entities.length,
      }),
    );
    try {
      const results = await analyzer.analyzeBatch(
        packet.map((chapter) => ({
          chapter,
          book: { language: 'ru' },
          context,
          reviewNotes: reviewNotes[chapter.index + 1],
        })),
      );
      Object.assign(event, metrics, { status: 200, valid: [], invalid: [] });
      state.outageAttempts = 0;
      state.rejection = undefined;
      results.forEach((result, i) => {
        const c = packet[i],
          job = state.jobs[c.index];
        if (result) {
          state.completed[c.index] = result;
          event.valid!.push(c.index + 1);
        } else {
          event.invalid!.push(c.index + 1);
          job.single = true;
          job.failures += packet.length === 1 ? 1 : 0;
          job.due = Date.now() + 30000;
          job.blocked = job.failures >= 3;
        }
      });
    } catch (e) {
      const error = e as {
        status?: number;
        message?: string;
        headers?: Headers;
      };
      const status = Number(error.status) || 0;
      event.status = status;
      event.latencyMs = Date.now() - now;
      event.error = String(error.message ?? 'Request failed')
        .replaceAll(key, '[REDACTED]')
        .slice(0, 1800);
      event.headers =
        error.headers instanceof Headers
          ? Object.fromEntries(
              [...error.headers].filter(([k]) =>
                /ratelimit|rate-limit|retry-after/i.test(k),
              ),
            )
          : {};
      event.retryAfterMs = retryAfter(e, Date.now());
      if (
        [401, 403, 404].includes(status) ||
        (status === 400 &&
          /API_KEY_INVALID|API key not valid/i.test(event.error))
      ) {
        await save();
        await exportResults();
        throw new RunError(
          'Provider rejected key/access/model; no automatic retry.',
        );
      }
      if (status === 400) {
        if (packet.length === 1) {
          const signature = event.error;
          if (
            state.rejection?.signature === signature &&
            state.rejection.section !== packet[0].index
          ) {
            await save();
            await exportResults();
            throw new RunError(
              'Identical HTTP 400 on distinct sections; configuration pause.',
            );
          }
          state.rejection = { signature, section: packet[0].index };
          state.jobs[packet[0].index].blocked = true;
        } else
          packet.forEach((c) => {
            state.jobs[c.index].single = true;
          });
      } else {
        state.rejection = undefined;
        const sectionError =
          e instanceof InvalidAnalysis ||
          (status < 500 &&
            /timeout|timed out/i.test(
              String((e as Error).name) + ' ' + event.error,
            ));
        if (sectionError) {
          for (const c of packet) {
            const job = state.jobs[c.index];
            job.single = true;
            job.failures += packet.length === 1 ? 1 : 0;
            job.due = Date.now() + backoff(job.failures);
            job.blocked = job.failures >= 3;
          }
        } else {
          state.cooldown =
            Date.now() + backoff(state.outageAttempts++, event.retryAfterMs);
        }
      }
    }
    await save();
    await exportResults();
    console.log(
      JSON.stringify({
        request: state.requests.length,
        status: event.status,
        valid: event.valid,
        invalid: event.invalid,
        latencyMs: event.latencyMs,
        completed: Object.keys(state.completed).length,
      }),
    );
  }
  await exportResults();
  await save();
  const missing = chapters.filter((c) => !state.completed[c.index]);
  if (missing.length)
    throw new RunError(
      'Incomplete: blocked sections ' +
        missing.map((c) => c.index + 1).join(','),
    );
  console.log(
    JSON.stringify({
      complete: true,
      sections: chapters.length,
      requests: state.requests.length,
      out,
    }),
  );
}
