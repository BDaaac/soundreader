import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  List,
  MoreVertical,
  Music2,
  Pause,
  Play,
  Search,
  SkipForward,
  Sun,
} from 'lucide-react';
import type { Book, Chapter, Position } from '../core/model';
import { db, repository } from '../storage/repository';
import {
  FoliateReader,
  TextReader,
  type ReaderView,
  type Theme,
} from '../reader/ReaderView';
import { bindReadingGestures } from '../reader/gestures';
import { pageKey } from '../reader/keyboard';
import { music } from '../music/controller';
import { useBookSearch } from './useBookSearch';
import { Contents } from './Contents';
import { Sheet } from './Sheet';
import { ScenePanel } from './ScenePanel';
import { ReadingSettings, useWakeLock } from './ReadingSettings';
import type { ReadingPreferences } from './preferences';

export function Reading({
  book,
  onError,
  home,
  settings,
  prefs,
  change,
}: {
  book: Book;
  onError: (s: string) => void;
  home: () => void;
  settings: () => void;
  prefs: ReadingPreferences;
  change: (p: ReadingPreferences) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const adapter = useRef<ReaderView | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [position, setPosition] = useState<Position>();
  const [ready, setReady] = useState(false);
  const [chrome, setChrome] = useState(false);
  const [panel, setPanel] = useState<
    'toc' | 'style' | 'search' | 'more' | 'scene' | undefined
  >();
  const [query, setQuery] = useState('');
  const { results, searching } = useBookSearch(
    chapters,
    query,
    panel === 'search',
  );
  const [seek, setSeek] = useState<number>();
  const initialPrefs = useRef(prefs);
  const sound = useSyncExternalStore(music.subscribe, music.getSnapshot);
  const wakeStatus = useWakeLock(prefs.wake);
  const current = chapters[position?.chapter ?? 0];
  const percent = Math.round(
    (position?.fraction ??
      (position?.chapter ?? 0) / Math.max(1, chapters.length)) * 100,
  );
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
      if (cancelled) return;
      await document.fonts.load(
        `${initialPrefs.current.font}px "${initialPrefs.current.family}"`,
        'Текст',
      );
      if (cancelled) return;
      setChapters(cs);
      await reader.open(host.current!, book, cs, pos, (p) => {
        if (cancelled) return;
        setPosition(p);
        if (
          (p.fraction ?? 0) >= 0.995 ||
          (p.chapter === cs.length - 1 &&
            p.page !== undefined &&
            p.pages !== undefined &&
            p.page >= p.pages - 1)
        )
          void db.transaction('rw', db.settings, async () => {
            const completed = await repository.setting<string[]>(
              'completedBooks',
              [],
            );
            if (!completed.includes(book.id))
              await repository.setSetting('completedBooks', [
                ...completed,
                book.id,
              ]);
          });
        void repository
          .savePosition(p)
          .catch(() => onError('Не удалось сохранить место чтения.'));
      });
      if (cancelled) return;
      reader.style(
        initialPrefs.current.font,
        initialPrefs.current.theme,
        initialPrefs.current,
      );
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
    let cancelled = false;
    if (ready)
      void document.fonts
        .load(`${prefs.font}px "${prefs.family}"`, 'Текст')
        .then(() => {
          if (!cancelled)
            adapter.current?.style(prefs.font, prefs.theme, prefs);
        });
    return () => {
      cancelled = true;
    };
  }, [ready, prefs]);
  useEffect(() => {
    const node = host.current!;
    const handle = (e: Event) => {
      const kind = (e as CustomEvent<string>).detail;
      if (kind === 'chrome') setChrome((v) => !v);
      else actionRef.current(kind as 'next' | 'prev');
    };
    node.addEventListener('reading-gesture', handle);
    const unbind = bindReadingGestures(node, node);
    return () => {
      node.removeEventListener('reading-gesture', handle);
      unbind();
    };
  }, [onError]);
  const action = (direction: 'next' | 'prev') => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      host.current?.animate(
        [
          {
            opacity: 0.65,
            transform: `translateX(${direction === 'next' ? 5 : -5}px)`,
          },
          { opacity: 1, transform: 'translateX(0)' },
        ],
        { duration: 160 },
      );
    void adapter.current?.[direction]().catch(() =>
      onError('Не удалось перелистнуть страницу.'),
    );
  };
  const actionRef = useRef(action);
  actionRef.current = action;
  const jump = (index: number) => {
    void adapter.current
      ?.goTo(index)
      .catch(() => onError('Не удалось открыть главу.'));
    setPanel(undefined);
  };
  const cycleTheme = () => {
    const themes: Theme[] = ['light', 'sepia', 'dark', 'black'];
    change({ ...prefs, theme: themes[(themes.indexOf(prefs.theme) + 1) % 4] });
  };
  return (
    <main
      className={`reading theme-${prefs.theme} ${chrome ? 'chrome-visible' : ''}`}
      onKeyDown={(e) => {
        if (panel) return;
        const direction = pageKey(e.nativeEvent);
        if (direction) {
          e.preventDefault();
          action(direction);
        }
        if (e.key === 'Escape') setChrome((v) => !v);
      }}
    >
      <a className="skip-link" href="#reader-text">
        К тексту
      </a>
      <div
        className="reader-host"
        id="reader-text"
        ref={host}
        tabIndex={0}
        data-testid="reader"
        aria-label="Текст книги"
      />
      {!ready && (
        <p className="reading-loading" role="status">
          Открываем книгу…
        </p>
      )}
      <button
        className="edge-control edge-prev"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        disabled={!ready}
        aria-label="Предыдущая страница"
        onClick={() => action('prev')}
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <button
        className="edge-control edge-next"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        disabled={!ready}
        aria-label="Следующая страница"
        onClick={() => action('next')}
      >
        <ChevronRight aria-hidden="true" />
      </button>
      <button
        className="reader-access"
        aria-label="Показать панели чтения"
        onClick={() => setChrome((v) => !v)}
      >
        Панели чтения
      </button>
      {chrome && (
        <>
          <header className="reader-top">
            <button
              className="icon-button"
              aria-label="В библиотеку"
              onClick={home}
            >
              <ArrowLeft aria-hidden="true" />
            </button>
            <div>
              <strong>{book.title}</strong>
              <small>{current?.title}</small>
            </div>
            <button
              className="icon-button"
              aria-label="Поиск в книге"
              onClick={() => setPanel('search')}
            >
              <Search aria-hidden="true" />
            </button>
            <button
              className="icon-button"
              aria-label="Меню чтения"
              onClick={() => setPanel('more')}
            >
              <MoreVertical aria-hidden="true" />
            </button>
          </header>
          <footer className="reader-bottom">
            <div className="progress-caption">
              <span>
                {seek === undefined ? current?.title : chapters[seek]?.title}
              </span>
              <strong>
                {seek === undefined
                  ? percent
                  : Math.round((seek / Math.max(1, chapters.length - 1)) * 100)}
                %
              </strong>
            </div>
            <input
              aria-label="Положение в книге"
              type="range"
              min="0"
              max={Math.max(0, chapters.length - 1)}
              value={seek ?? position?.chapter ?? 0}
              onChange={(e) => setSeek(Number(e.target.value))}
              onPointerUp={(e) => {
                jump(Number(e.currentTarget.value));
                setSeek(undefined);
              }}
              onKeyUp={(e) => {
                if (
                  [
                    'ArrowLeft',
                    'ArrowRight',
                    'Home',
                    'End',
                    'PageUp',
                    'PageDown',
                  ].includes(e.key)
                ) {
                  jump(Number(e.currentTarget.value));
                  setSeek(undefined);
                }
              }}
              onPointerCancel={() => setSeek(undefined)}
            />
            <nav aria-label="Панели чтения">
              <button onClick={() => setPanel('toc')}>
                <List aria-hidden="true" />
                <span>Оглавление</span>
              </button>
              <button aria-label="Оформление" onClick={() => setPanel('style')}>
                <span className="aa">Аа</span>
                <span>Оформление</span>
              </button>
              <button onClick={cycleTheme}>
                <Sun aria-hidden="true" />
                <span>Тема</span>
              </button>
              <button onClick={() => setPanel('scene')}>
                <Music2 aria-hidden="true" />
                <span>Сцена / Музыка</span>
              </button>
            </nav>
          </footer>
        </>
      )}
      <output hidden data-testid="position" aria-live="off">
        <span>{current?.title ?? 'Открываем…'}</span>
        <span>
          {position
            ? `Раздел ${position.chapter + 1} · Абзац ${position.paragraph + 1}${position.page !== undefined ? ` · Стр. ${position.page + 1}${position.pages ? `/${position.pages}` : ''}` : ''}`
            : ''}
        </span>
        <span>{percent}%</span>
      </output>
      <div className="reading-status">
        <span>{current?.title}</span>
        <span>
          {position?.page !== undefined
            ? `${position.page + 1} / ${position.pages ?? 1}`
            : '…'}
        </span>
        <span>{percent}%</span>
      </div>
      {sound.track && (
        <div className={`mini-player ${chrome ? 'above-toolbar' : ''}`}>
          <button
            className="mini-title"
            onClick={() => setPanel('scene')}
            aria-label={`Сцена и музыка: ${sound.track}`}
          >
            <Music2 size={18} aria-hidden="true" />
            <span>{sound.track}</span>
          </button>
          <button
            className="icon-button"
            aria-label={
              sound.playing ? 'Приостановить музыку' : 'Продолжить музыку'
            }
            onClick={() => void (sound.playing ? music.pause() : music.start())}
          >
            {sound.playing ? (
              <Pause aria-hidden="true" />
            ) : (
              <Play aria-hidden="true" />
            )}
          </button>
          <button
            className="icon-button"
            aria-label="Следующий трек"
            onClick={() => void music.resetTrack()}
          >
            <SkipForward aria-hidden="true" />
          </button>
        </div>
      )}
      {panel === 'toc' && (
        <Sheet title="Оглавление" close={() => setPanel(undefined)} full>
          <Contents
            chapters={chapters}
            current={position?.chapter ?? 0}
            jump={jump}
          />
        </Sheet>
      )}
      {panel === 'style' && (
        <Sheet title="Оформление" close={() => setPanel(undefined)}>
          <ReadingSettings value={prefs} change={change} status={wakeStatus} />
        </Sheet>
      )}
      {panel === 'more' && (
        <Sheet title="Меню чтения" close={() => setPanel(undefined)}>
          <div className="menu-actions">
            <button onClick={() => setPanel('toc')}>Оглавление</button>
            <button onClick={() => setPanel('search')}>Поиск в книге</button>
            <button
              onClick={() => {
                setPanel(undefined);
                settings();
              }}
            >
              Настройки
            </button>
            <button onClick={home}>В библиотеку</button>
          </div>
        </Sheet>
      )}
      {panel === 'search' && (
        <Sheet title="Поиск в книге" close={() => setPanel(undefined)} full>
          <label className="search-field">
            Текст или название главы
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Введите от двух букв…"
            />
          </label>
          <p className="hint">
            Переход к главе с совпадением. Показаны первые 60 глав.
          </p>
          {searching && <p role="status">Ищем…</p>}
          {!searching && query.trim().length >= 2 && !results.length && (
            <p role="status">Совпадений нет. Попробуйте другое слово.</p>
          )}
          {results.map(({ chapter, excerpt }) => (
            <button
              className="search-result"
              key={chapter.id}
              onClick={() => jump(chapter.index)}
            >
              {chapter.title}
              <small>{excerpt?.slice(0, 180)}</small>
            </button>
          ))}
        </Sheet>
      )}
      <Sheet
        title="Сцена и музыка"
        open={panel === 'scene'}
        close={() => setPanel(undefined)}
      >
        <ScenePanel chapters={chapters} position={position} />
      </Sheet>
    </main>
  );
}
