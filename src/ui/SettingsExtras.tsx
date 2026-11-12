import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Book } from '../core/model';
import { db, repository } from '../storage/repository';
import {
  analysisModel,
  defaultAnalysisSettings,
  queue,
  type AnalysisSettings,
} from '../analysis/queue';
import { cacheKey } from '../analysis/analyzer';
import { AnalysisImport } from './AnalysisImport';
import { fileSize } from '../storage/library';
import { BookAnalytics } from './MusicPlayer';
import { buildDemand } from '../music/demand';
import type { Analysis } from '../analysis/schema';
export function AnalysisStatus({
  book,
  onImported,
}: {
  book?: Book;
  onImported: () => void;
}) {
  const books =
    useLiveQuery(() => db.books.filter((b) => !b.deletedAt).toArray()) ?? [];
  const [chosen, setChosen] = useState(book?.id ?? '');
  const bookId = chosen || books[0]?.id;
  const chapters =
    useLiveQuery(
      () =>
        bookId
          ? db.chapters.where('bookId').equals(bookId).sortBy('index')
          : [],
      [bookId],
    ) ?? [];
  const position = useLiveQuery(
    () => (bookId ? db.positions.get(bookId) : undefined),
    [bookId],
  );
  const settings =
    useLiveQuery(() =>
      repository.setting<AnalysisSettings>('analysis', defaultAnalysisSettings),
    ) ?? defaultAnalysisSettings;
  const model = analysisModel(settings);
  const rows =
    useLiveQuery(
      () => db.analyses.bulkGet(chapters.map((c) => cacheKey(c.hash, model))),
      [chapters, model],
    ) ?? [];
  const jobs =
    useLiveQuery(
      () => (bookId ? db.queue.where('bookId').equals(bookId).toArray() : []),
      [bookId],
    ) ?? [];
  const usage =
    useLiveQuery(
      () =>
        repository.setting<{ at: number; tokens: number }[]>(
          `usage:${model}`,
          [],
        ),
      [model],
    ) ?? [];
  const [status, setStatus] = useState('');
  const [analytics, setAnalytics] = useState(false);
  const selectedBook = books.find((b) => b.id === bookId);
  const analyses = rows
    .filter((r) => r?.source === 'gemini')
    .map((r) => r!.data as Analysis);
  const run = async (all: boolean) => {
    if (!settings.consent || !settings.apiKey || !settings.enabled) {
      setStatus('Сохраните ключ, согласие и включите фоновый анализ.');
      return;
    }
    if (
      !window.confirm(
        all
          ? 'Заново проанализировать всю книгу? Это расходует квоту Gemini.'
          : 'Заново проанализировать текущую главу?',
      )
    )
      return;
    try {
      for (const c of all
        ? chapters
        : chapters.filter((c) => c.index === (position?.chapter ?? 0)))
        await queue.reanalyze(c, model);
      setStatus('Анализ добавлен в очередь.');
    } catch {
      setStatus('Не удалось обновить очередь.');
    }
  };
  const day = usage.filter((u) => u.at > Date.now() - 86400000);
  return (
    <div className="analysis-status">
      <label>
        Книга для анализа
        <select
          value={bookId ?? ''}
          onChange={(e) => setChosen(e.target.value)}
        >
          {books.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
        </select>
      </label>
      <p>
        Готово {rows.filter(Boolean).length} из {chapters.length} · Ошибки:{' '}
        {jobs.filter((j) => j.status === 'blocked').length}
      </p>
      {jobs
        .filter((j) => j.status === 'blocked')
        .map((j) => (
          <p role="alert" key={j.key}>
            {j.failure || 'Ошибка анализа главы'}
          </p>
        ))}
      <p className="hint">
        За 24 часа: {day.length} запросов ·{' '}
        {day.reduce((sum, u) => sum + u.tokens, 0).toLocaleString('ru')}{' '}
        зарезервированных токенов. Лимит: {settings.rpd} запросов.
      </p>
      {bookId && <AnalysisImport bookId={bookId} onImported={onImported} />}
      <div className="menu-actions">
        <button
          type="button"
          disabled={!chapters.length}
          onClick={() => void run(false)}
        >
          Переанализировать главу
        </button>
        <button
          type="button"
          disabled={!chapters.length}
          onClick={() => void run(true)}
        >
          Переанализировать книгу
        </button>
        <button
          type="button"
          disabled={!jobs.some((j) => j.status === 'blocked')}
          onClick={() => {
            void db.queue
              .where('bookId')
              .equals(bookId!)
              .filter((j) => j.status === 'blocked')
              .modify({ status: 'pending', attempts: 0, due: 0 })
              .then(() => setStatus('Повтор добавлен в очередь.'))
              .catch(() => setStatus('Не удалось повторить анализ.'));
          }}
        >
          Повторить ошибки
        </button>
      </div>
      {status && <p role="status">{status}</p>}
      <button
        type="button"
        disabled={!selectedBook}
        onClick={() => setAnalytics(true)}
      >
        Аналитика и палитра
      </button>
      {analytics && selectedBook && (
        <BookAnalytics
          book={selectedBook}
          demand={buildDemand(selectedBook, analyses)}
          analyses={analyses}
          close={() => setAnalytics(false)}
        />
      )}
    </div>
  );
}
export function StorageSettings() {
  const [usage, setUsage] = useState<StorageEstimate>();
  const [status, setStatus] = useState('');
  useEffect(() => {
    void navigator.storage.estimate().then(setUsage);
  }, []);
  return (
    <div>
      <p>
        Занято {fileSize(usage?.usage)} из {fileSize(usage?.quota)}
      </p>
      <button
        type="button"
        onClick={() => {
          void (async () => {
            for (const key of await caches.keys()) await caches.delete(key);
            setStatus(
              'Кэш приложения очищен. Книги и анализы сохранены. Для повторной загрузки приложения понадобится интернет.',
            );
          })().catch(() => setStatus('Не удалось очистить кэш.'));
        }}
      >
        Очистить кэш приложения
      </button>
      {status && <p role="status">{status}</p>}
    </div>
  );
}
