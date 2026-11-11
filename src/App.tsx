import { pageKey } from './reader/keyboard';
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, repository } from './storage/repository';
import type { Book, Chapter, Position } from './core/model';
import { importBook } from './import/importBook';
import {
  FoliateReader,
  TextReader,
  type ReaderView,
  type Theme,
} from './reader/ReaderView';
import { t } from './i18n';
import { Settings } from './ui/Settings';
import { ScenePanel } from './ui/ScenePanel';
import { startQueue } from './analysis/queue';
export function App() {
  const books =
    useLiveQuery(() => db.books.orderBy('importedAt').reverse().toArray()) ??
    [];
  const [showSettings, setShowSettings] = useState(false);
  useEffect(startQueue, []);
  const [book, setBook] = useState<Book>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void repository.setting('lastBook', '').then(async (id) => {
      if (id) setBook(await db.books.get(id));
    });
  }, []);
  const open = (b: Book) => {
    setError('');
    setBook(b);
    void repository.setSetting('lastBook', b.id);
  };
  async function add(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      open(await importBook(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить книгу.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app">
      <header className="app-header">
        <button
          className="brand"
          onClick={() => {
            setError('');
            setBook(undefined);
            void repository.setSetting('lastBook', '');
          }}
        >
          SoundReader<span>История задаёт тон</span>
        </button>
        <button onClick={() => setShowSettings(true)}>{t('settings')}</button>
      </header>
      {showSettings && <Settings close={() => setShowSettings(false)} />}{' '}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {book ? (
        <Reading key={book.id} book={book} onError={setError} />
      ) : (
        <main
          className="library"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void add(e.dataTransfer.files[0]);
          }}
        >
          <div className="library-heading">
            <div>
              <h1>{t('library')}</h1>
              <p>Истории, к которым хочется вернуться.</p>
            </div>
            <label className="primary file-button">
              {busy ? 'Обрабатываем книгу…' : t('importBook')}
              <input
                aria-label={t('importBook')}
                type="file"
                accept=".epub,.fb2,.txt"
                disabled={busy}
                onChange={(e) => void add(e.target.files?.[0])}
              />
            </label>
          </div>
          {books.length ? (
            <div className="books">
              {books.map((b, i) => (
                <button className="book-row" key={b.id} onClick={() => open(b)}>
                  <span
                    className="book-spine"
                    style={{
                      background: ['#536b83', '#8176a8', '#548078'][i % 3],
                    }}
                  >
                    {b.format.toUpperCase()}
                  </span>
                  <span>
                    <strong>{b.title}</strong>
                    <small>{b.author || 'Автор не указан'}</small>
                  </span>
                  <span className="book-count">{b.chapterCount} разделов</span>
                  <span>Читать</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty">
              <div className="book-mark">❧</div>
              <h2>{t('empty')}</h2>
              <p>{t('importHint')}</p>
            </div>
          )}
          <p className="muted">{t('noAudio')}</p>
        </main>
      )}
    </div>
  );
}
function Reading({
  book,
  onError,
}: {
  book: Book;
  onError: (s: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const adapter = useRef<ReaderView | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [position, setPosition] = useState<Position>();
  const [ready, setReady] = useState(false);
  const [font, setFont] = useState(20);
  const [theme, setTheme] = useState<Theme>('light');
  useEffect(() => {
    let cancelled = false;
    const reader =
      book.format === 'txt' ? new TextReader() : new FoliateReader();
    adapter.current = reader;
    void (async () => {
      const cs = (
        await db.chapters.where('bookId').equals(book.id).toArray()
      ).sort((a, b) => a.index - b.index);
      const pos = await repository.readPosition(book.id);
      const prefs = await repository.setting('reader', {
        font: 20,
        theme: 'light' as Theme,
      });
      if (cancelled) return;
      setChapters(cs);
      setFont(prefs.font);
      setTheme(prefs.theme);
      await reader.open(host.current!, book, cs, pos, (p) => {
        if (cancelled) return;
        setPosition(p);
        void repository
          .savePosition(p)
          .catch(() => onError('Не удалось сохранить место чтения.'));
      });
      if (cancelled) return;
      reader.style(prefs.font, prefs.theme);
      setReady(true);
    })().catch(() =>
      onError(
        'Не удалось открыть книгу. Проверьте доступ к локальному хранилищу.',
      ),
    );
    return () => {
      cancelled = true;
      reader.destroy();
    };
  }, [book, onError]);
  useEffect(() => {
    if (ready) {
      adapter.current?.style(font, theme);
      void repository.setSetting('reader', { font, theme });
    }
  }, [font, theme, ready]);
  useEffect(() => {
    document
      .querySelector('.toc [aria-current]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [position?.chapter]);
  const action = (kind: 'next' | 'prev') => {
    void adapter.current?.[kind]().catch(() =>
      onError('Не удалось перейти на страницу.'),
    );
  };
  return (
    <main
      className={`reading theme-${theme}`}
      onKeyDown={(event) => {
        const direction = pageKey(event.nativeEvent);
        if (direction) {
          event.preventDefault();
          action(direction);
        }
      }}
    >
      <a className="skip-link" href="#reader-text">
        К тексту
      </a>
      <aside className="toc">
        <h2>{book.title}</h2>
        <p>{book.author}</p>
        <h3>{t('chapters')}</h3>
        <nav aria-label={t('chapters')}>
          {chapters.map((c) => (
            <button
              tabIndex={c.index === (position?.chapter ?? 0) ? 0 : -1}
              onKeyDown={(event) => {
                const buttons = Array.from(
                  event.currentTarget.parentElement!.querySelectorAll('button'),
                );
                const next =
                  event.key === 'ArrowDown'
                    ? c.index + 1
                    : event.key === 'ArrowUp'
                      ? c.index - 1
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? buttons.length - 1
                          : undefined;
                if (next !== undefined) {
                  event.preventDefault();
                  buttons[
                    Math.max(0, Math.min(buttons.length - 1, next))
                  ]?.focus();
                }
              }}
              aria-current={
                c.index === position?.chapter ? 'location' : undefined
              }
              key={c.id}
              onClick={() => void adapter.current?.goTo(c.index)}
            >
              {c.title}
            </button>
          ))}
        </nav>
      </aside>
      <section className="reader-column">
        <div className="reader-toolbar">
          <label>
            {t('fontSize')}
            <input
              aria-label={t('fontSize')}
              type="range"
              min="14"
              max="32"
              value={font}
              onChange={(e) => setFont(Number(e.target.value))}
            />
          </label>
          <select
            aria-label="Тема"
            value={theme}
            onChange={(e) => setTheme(e.target.value as Theme)}
          >
            {(['light', 'dark', 'sepia'] as const).map((x) => (
              <option key={x} value={x}>
                {t(x)}
              </option>
            ))}
          </select>
        </div>
        {!ready && <p role="status">{t('loading')}</p>}
        <div
          ref={host}
          id="reader-text"
          tabIndex={-1}
          className="reader-host"
          data-testid="reader"
        />
        <footer className="page-controls">
          <button
            disabled={!ready}
            aria-label={t('prev')}
            onClick={() => action('prev')}
          >
            Назад
          </button>
          <output data-testid="position">
            {position
              ? `Раздел ${position.chapter + 1} · Абзац ${position.paragraph + 1}${position.page !== undefined ? ` · Стр. ${position.page + 1}` : ''}`
              : '…'}
          </output>
          <button
            disabled={!ready}
            aria-label={t('next')}
            onClick={() => action('next')}
          >
            Дальше
          </button>
        </footer>
      </section>
      <ScenePanel chapters={chapters} position={position} />
    </main>
  );
}
