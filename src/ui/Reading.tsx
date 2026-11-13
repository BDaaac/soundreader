import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useDialogHistory } from './dialogHistory';
import {
  Bookmark,
  Settings2,
  Volume2,
  Copy,
  Quote,
  Pencil,
  Share2,
  X,
  RotateCw,
  ChevronDown,
} from 'lucide-react';
import { library, samePage } from '../storage/library';
import type { TextSelection } from '../reader/annotations';
import { BookPanel } from './BookPanel';
import { ReadAloud } from './ReadAloud';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  List,
  MoreVertical,
  Music2,
  Search,
  Sun,
} from 'lucide-react';
import type { Book, Chapter, Position } from '../core/model';
import { db, repository } from '../storage/repository';
import {
  FoliateReader,
  TextReader,
  type ReaderView,
} from '../reader/ReaderView';
import { bindReadingGestures } from '../reader/gestures';
import { pageKey, volumeKeyDirection } from '../reader/keyboard';
import { useBookSearch } from './useBookSearch';
import { Sheet } from './Sheet';
import { ScenePanel } from './ScenePanel';
import { music } from '../music/controller';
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
  settings: (section?: string) => void;
  prefs: ReadingPreferences;
  change: (p: ReadingPreferences) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const adapter = useRef<ReaderView | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [position, setPosition] = useState<Position>();
  const [ready, setReady] = useState(false);
  const [selection, setSelection] = useState<TextSelection>();
  const [note, setNote] = useState<string>();
  const [footnote, setFootnote] = useState<{
    title: string;
    text: string;
    href?: string;
  }>();
  const [notice, setNotice] = useState('');
  const [color, setColor] = useState<'gold' | 'green' | 'blue' | 'pink'>(
    'gold',
  );
  const [brightness, setBrightness] = useState(1);
  const [brightnessOpen, setBrightnessOpen] = useState(true);
  const [returnTo, setReturnTo] = useState<Position>();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2500);
    return () => clearTimeout(timer);
  }, [notice]);
  const annotations = useLiveQuery(
    () => db.annotations.where('bookId').equals(book.id).toArray(),
    [book.id],
  );
  useEffect(() => {
    if (ready) adapter.current?.setAnnotations(annotations ?? []);
  }, [annotations, ready]);
  useEffect(() => {
    const node = host.current!;
    const selected = (event: Event) =>
      setSelection((event as CustomEvent<TextSelection>).detail);
    const onFootnote = (event: Event) =>
      setFootnote(
        (
          event as CustomEvent<{
            title: string;
            text: string;
            href?: string;
          }>
        ).detail,
      );
    node.addEventListener('reading-selection', selected);
    node.addEventListener('reading-footnote', onFootnote);
    return () => {
      node.removeEventListener('reading-selection', selected);
      node.removeEventListener('reading-footnote', onFootnote);
    };
  }, []);
  useEffect(() => {
    let lastActivity = Date.now();
    const active = () => {
      lastActivity = Date.now();
    };
    const timer = setInterval(() => {
      if (!document.hidden && Date.now() - lastActivity < 120000)
        void db.books
          .where('id')
          .equals(book.id)
          .modify((b) => {
            b.readingSeconds = (b.readingSeconds ?? 0) + 15;
          });
    }, 15000);
    host.current?.addEventListener('reading-gesture', active);
    const node = host.current;
    return () => {
      clearInterval(timer);
      node?.removeEventListener('reading-gesture', active);
    };
  }, [book.id]);
  const saveQuote = async () => {
    if (!selection) return;
    try {
      const { rect: _rect, ...anchor } = selection;
      void _rect;
      await library.quote({
        ...anchor,
        color,
        bookId: book.id,
        note: note ?? '',
      });
      adapter.current?.clearSelection();
      setSelection(undefined);
      setNote(undefined);
      setNotice('Цитата сохранена');
    } catch {
      onError('Не удалось сохранить цитату.');
    }
  };
  const copySelection = async (share = false) => {
    if (!selection) return;
    try {
      if (share && navigator.share)
        await navigator.share({ title: book.title, text: selection.text });
      else {
        await navigator.clipboard.writeText(selection.text);
        setNotice('Текст скопирован');
      }
      setSelection(undefined);
      adapter.current?.clearSelection();
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        onError(
          'Не удалось поделиться текстом. Используйте меню выделения браузера.',
        );
    }
  };
  const [chrome, setChrome] = useState(false);
  const sound = useSyncExternalStore(music.subscribe, music.getSnapshot);
  useDialogHistory(chrome, () => setChrome(false));
  const [panel, setPanel] = useState<
    'toc' | 'style' | 'search' | 'more' | 'scene' | 'speech' | undefined
  >();
  const [query, setQuery] = useState('');
  const { results, searching } = useBookSearch(
    chapters,
    query,
    panel === 'search',
  );
  const [seek, setSeek] = useState<number>();
  const initialPrefs = useRef(prefs);
  const lastPage = useRef<string | undefined>(undefined);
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
        const pageKey = `${p.chapter}:${p.page ?? p.paragraph}`;
        if (lastPage.current && lastPage.current !== pageKey && !p.navigation)
          void db.books
            .where('id')
            .equals(book.id)
            .modify((b) => {
              b.pagesRead = (b.pagesRead ?? 0) + 1;
            });
        lastPage.current = pageKey;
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
      if (book.fileSize === undefined)
        void repository
          .readBytes(book)
          .then((file) => db.books.update(book.id, { fileSize: file.size }));
      setReady(true);
      void db.books
        .where('id')
        .equals(book.id)
        .modify((b) => {
          b.readingSessions = (b.readingSessions ?? 0) + 1;
        });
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
    setSelection(undefined);
    setChrome(false);
    void adapter.current?.[direction]().catch(() =>
      onError('Не удалось перелистнуть страницу.'),
    );
  };
  const actionRef = useRef(action);
  actionRef.current = action;
  const [speechActive, setSpeechActive] = useState(false);
  const modalOpen = Boolean(panel || note !== undefined || footnote);
  useEffect(() => {
    const active = (prefs.volumeKeys ?? true) && !modalOpen && !speechActive;
    document.documentElement.dataset.volumePaging = active ? 'true' : 'false';
    const native = (
      window as unknown as {
        SoundReaderNative?: { setVolumePaging?: (v: boolean) => void };
      }
    ).SoundReaderNative;
    native?.setVolumePaging?.(active);
    return () => {
      document.documentElement.dataset.volumePaging = 'false';
      native?.setVolumePaging?.(false);
    };
  }, [prefs.volumeKeys, modalOpen, speechActive]);
  useEffect(() => {
    const opts = {
      volumeKeys: prefs.volumeKeys ?? true,
      invertVolumeKeys: prefs.invertVolumeKeys ?? false,
      modalOpen,
      speechActive,
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const direction = pageKey(e, opts);
      if (direction) {
        e.preventDefault();
        actionRef.current(direction);
      }
    };
    const onVolumeEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const direction = volumeKeyDirection(detail, opts);
      if (direction) {
        e.preventDefault();
        actionRef.current(direction);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('soundreader:volumekey', onVolumeEvent);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('soundreader:volumekey', onVolumeEvent);
    };
  }, [prefs.volumeKeys, prefs.invertVolumeKeys, modalOpen, speechActive]);
  const jump = (index: number) => {
    setReturnTo(position);
    void adapter.current
      ?.goTo(index)
      .catch(() => onError('Не удалось открыть главу.'));
    setPanel(undefined);
  };
  const seekTo = (fraction: number) => {
    setReturnTo(position);
    void adapter.current?.goToFraction(fraction);
    setSeek(undefined);
    setChrome(false);
  };
  const chapterTicks = chapters.filter(
    (_, i) => i % Math.max(1, Math.ceil(chapters.length / 100)) === 0,
  );
  const chapterFractions = adapter.current?.chapterFractions() ?? [];
  const seekChapter =
    seek === undefined
      ? 0
      : Math.max(
          0,
          Math.min(
            chapters.length - 1,
            chapterFractions.findLastIndex((f) => f <= seek),
          ),
        );
  return (
    <main
      className={`reading theme-${prefs.theme} ${chrome ? 'chrome-visible' : ''}`}
      onKeyDown={(e) => {
        if (e.nativeEvent.defaultPrevented || modalOpen) return;
        const direction = pageKey(e.nativeEvent, {
          volumeKeys: prefs.volumeKeys ?? true,
          invertVolumeKeys: prefs.invertVolumeKeys ?? false,
          modalOpen,
        });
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
        style={{ filter: `brightness(${brightness})` }}
        tabIndex={0}
        data-testid="reader"
        aria-label="Текст книги"
      />
      {!ready && (
        <p className="reading-loading" role="status">
          Открываем книгу…
        </p>
      )}
      {ready && chrome && (
        <button
          className={`bookmark-ribbon ${chrome ? 'with-chrome' : ''}`}
          aria-label="Закладка на странице"
          aria-pressed={
            annotations?.some(
              (a) => a.kind === 'bookmark' && samePage(a.position, position),
            ) ?? false
          }
          onClick={() => {
            if (position)
              void library
                .bookmark(
                  position,
                  position.snippet ||
                    current?.paragraphs[position.paragraph]?.slice(
                      position.offset ?? 0,
                      (position.offset ?? 0) + 120,
                    ) ||
                    current?.title ||
                    book.title,
                )
                .catch(() => onError('Не удалось сохранить закладку.'));
          }}
        >
          <Bookmark aria-hidden="true" />
        </button>
      )}
      {selection && (
        <div
          className="selection-toolbar"
          style={{
            top: Math.max(
              8,
              Math.min(
                innerHeight - 150,
                (selection.rect?.top ?? 180) > innerHeight * 0.25
                  ? (selection.rect?.top ?? 180) - 142
                  : (selection.rect?.bottom ?? 180) + 12,
              ),
            ),
            left: Math.max(
              8,
              Math.min(innerWidth - 360, selection.rect?.left ?? 8),
            ),
          }}
          role="toolbar"
          aria-label="Выделенный текст"
          onPointerDown={(e) => e.preventDefault()}
        >
          <button onClick={() => void copySelection()}>
            <Copy aria-hidden="true" />
            Копировать
          </button>
          <button onClick={() => void saveQuote()}>
            <Quote aria-hidden="true" />
            Цитата
          </button>
          <button onClick={() => setNote('')}>
            <Pencil aria-hidden="true" />
            Заметка
          </button>
          <button onClick={() => void copySelection(true)}>
            <Share2 aria-hidden="true" />
            Поделиться
          </button>
          <button
            aria-label="Закрыть выделение"
            onClick={() => {
              setSelection(undefined);
              adapter.current?.clearSelection();
            }}
          >
            <X aria-hidden="true" />
          </button>
          <div className="highlight-colors" aria-label="Цвет цитаты">
            {(
              [
                ['gold', 'Золотой'],
                ['green', 'Зелёный'],
                ['blue', 'Голубой'],
                ['pink', 'Розовый'],
              ] as const
            ).map(([key, label]) => (
              <button
                className={`highlight-color ${key}`}
                key={key}
                aria-label={label}
                aria-pressed={color === key}
                onClick={() => setColor(key)}
              />
            ))}
            <button
              aria-label="Найти выделенное в книге"
              onClick={() => {
                setQuery(selection.text);
                setPanel('search');
                setSelection(undefined);
              }}
            >
              <Search aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      {notice && (
        <output
          className="reader-notice"
          role="status"
          onClick={() => setNotice('')}
        >
          {notice}
        </output>
      )}
      {note !== undefined && (
        <Sheet title="Заметка к цитате" close={() => setNote(undefined)}>
          <blockquote>{selection?.text}</blockquote>
          <label>
            Заметка
            <textarea value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button onClick={() => void saveQuote()}>
            Сохранить цитату и заметку
          </button>
        </Sheet>
      )}
      {footnote !== undefined && (
        <Sheet title={footnote.title} close={() => setFootnote(undefined)}>
          <p className="footnote-popup-body">{footnote.text}</p>
        </Sheet>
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
        onClick={(e) => {
          setChrome((v) => !v);
          e.currentTarget.blur();
        }}
      >
        Панели чтения
      </button>
      {chrome && (
        <>
          <header className="reader-top">
            <div className="reader-tools">
              <button
                className="icon-button"
                aria-label="В библиотеку"
                onClick={home}
              >
                <ArrowLeft aria-hidden="true" />
              </button>
              <button
                className="icon-button"
                aria-label="Слушать"
                onClick={() => setPanel('speech')}
              >
                <Volume2 aria-hidden="true" />
              </button>
              <button
                className="icon-button"
                aria-label="Поиск в книге"
                onClick={() => setPanel('search')}
              >
                <Search aria-hidden="true" />
              </button>
              <button
                className="icon-button"
                aria-label="Оглавление"
                onClick={() => setPanel('toc')}
              >
                <List aria-hidden="true" />
              </button>
              <button
                className="icon-button"
                aria-label="Оформление"
                onClick={() => setPanel('style')}
              >
                <Settings2 aria-hidden="true" />
              </button>
              <button
                className={`icon-button ${sound.playing ? 'music-on' : ''}`}
                aria-label="Сцена / Музыка"
                title={
                  sound.track
                    ? [sound.track, sound.cue].filter(Boolean).join(' · ')
                    : undefined
                }
                onClick={() => setPanel('scene')}
              >
                <Music2 aria-hidden="true" />
              </button>
              <button
                className="icon-button"
                aria-label="Меню чтения"
                onClick={() => setPanel('more')}
              >
                <MoreVertical aria-hidden="true" />
              </button>
            </div>
            <div className="reader-book-heading">
              <strong>{book.title}</strong>
              <span>{book.author || 'Неизвестен'}</span>
              <div>
                <small>{current?.title}</small>
                <span>
                  стр. {(position?.page ?? 0) + 1} / {position?.pages ?? 1}
                </span>
              </div>
              {sound.playing && sound.track && (
                <button
                  type="button"
                  className="now-playing"
                  data-testid="now-playing"
                  onClick={() => setPanel('scene')}
                >
                  ♪ {sound.track}
                  {sound.cue && ` · ${sound.cue}`}
                </button>
              )}
            </div>
            <div className="brightness-row">
              <Sun aria-hidden="true" />
              {brightnessOpen && (
                <input
                  aria-label="Яркость страницы"
                  type="range"
                  min="0.35"
                  max="1"
                  step="0.05"
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                />
              )}
              <button
                className="icon-button"
                aria-label="Свернуть яркость"
                onClick={() => setBrightnessOpen(!brightnessOpen)}
              >
                <ChevronDown aria-hidden="true" />
              </button>
            </div>
          </header>
          <footer className="reader-bottom">
            {returnTo && (
              <div className="return-position">
                <button
                  onClick={() => {
                    void adapter.current?.jumpTo({
                      id: 'return',
                      bookId: book.id,
                      chapter: returnTo.chapter,
                      kind: 'bookmark',
                      start: 0,
                      end: 0,
                      text: '',
                      note: '',
                      createdAt: 0,
                      position: returnTo,
                      cfi: returnTo.cfi,
                    });
                    setReturnTo(undefined);
                    setChrome(false);
                  }}
                >
                  ‹ На прежнее место
                </button>
                <button onClick={() => setReturnTo(undefined)}>Очистить</button>
              </div>
            )}
            <div className="progress-caption">
              <strong>
                {position?.bookPages
                  ? `≈ ${(position.bookPage ?? 0) + 1} из ${position.bookPages}`
                  : `${(position?.page ?? 0) + 1} из ${position?.pages ?? 1} в главе`}
              </strong>
              <span>
                {seek === undefined ? percent : Math.round(seek * 100)}%
              </span>
              <button
                className="icon-button"
                aria-label="Зафиксировать ориентацию"
                onClick={() => {
                  void (async () => {
                    try {
                      await document.documentElement.requestFullscreen();
                      await (
                        screen.orientation as ScreenOrientation & {
                          lock: (mode: string) => Promise<void>;
                        }
                      ).lock(
                        screen.orientation.type.startsWith('landscape')
                          ? 'landscape'
                          : 'portrait',
                      );
                    } catch {
                      setNotice(
                        'Браузер не поддерживает фиксацию ориентации. Используйте системную настройку.',
                      );
                    }
                  })();
                }}
              >
                <RotateCw aria-hidden="true" />
              </button>
            </div>
            {seek !== undefined && (
              <p className="seek-preview">
                {chapters[seekChapter]?.title} · {Math.round(seek * 100)}%
              </p>
            )}
            <input
              aria-label="Положение в книге"
              type="range"
              min="0"
              max="1"
              step="0.001"
              value={seek ?? position?.fraction ?? 0}
              onChange={(e) => setSeek(Number(e.target.value))}
              onPointerUp={(e) => {
                seekTo(Number(e.currentTarget.value));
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
                  seekTo(Number(e.currentTarget.value));
                  setSeek(undefined);
                }
              }}
              onPointerCancel={() => setSeek(undefined)}
            />
            <div className="chapter-ticks" aria-hidden="true">
              {chapterTicks.map((c) => (
                <i
                  key={c.id}
                  style={{
                    left: `${(chapterFractions[c.index] ?? c.index / chapters.length) * 100}%`,
                  }}
                />
              ))}
            </div>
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
      {!chrome && (
        <div className="quiet-progress" aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
          {chapterTicks.map((c) => (
            <i
              key={c.id}
              style={{
                left: `${(chapterFractions[c.index] ?? c.index / chapters.length) * 100}%`,
              }}
            />
          ))}
        </div>
      )}
      {panel === 'toc' && (
        <Sheet title={book.title} close={() => setPanel(undefined)} full>
          <BookPanel
            chapters={chapters}
            current={position?.chapter ?? 0}
            jump={jump}
            go={(annotation) => {
              void adapter.current
                ?.jumpTo(annotation)
                .catch(() =>
                  onError('Не удалось перейти к сохранённому месту.'),
                );
              setPanel(undefined);
            }}
          />
        </Sheet>
      )}
      {panel === 'style' && (
        <Sheet
          className="quick-settings"
          title="Оформление"
          close={() => setPanel(undefined)}
        >
          <ReadingSettings value={prefs} change={change} status={wakeStatus} />
          <button
            onClick={() => {
              setPanel(undefined);
              settings();
            }}
          >
            Общие настройки
          </button>
        </Sheet>
      )}
      {panel === 'more' && (
        <Sheet title="Меню чтения" close={() => setPanel(undefined)}>
          <div className="menu-actions">
            <button onClick={() => setPanel('toc')}>Оглавление</button>
            <button onClick={() => setPanel('search')}>Поиск в книге</button>
            <button onClick={() => setPanel('speech')}>Чтение вслух</button>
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
      <ReadAloud
        onStart={() => setChrome(false)}
        onActiveChange={setSpeechActive}
        chapters={chapters}
        position={position}
        reader={adapter.current}
        open={panel === 'speech'}
        close={() => setPanel(undefined)}
        reopen={() => setPanel('speech')}
        chrome={chrome}
      />
      <Sheet
        title="Сцена и музыка"
        open={panel === 'scene'}
        close={() => setPanel(undefined)}
      >
        <ScenePanel
          chapters={chapters}
          position={position}
          settingsLink={(section) => {
            setPanel(undefined);
            settings(section);
          }}
        />
      </Sheet>
    </main>
  );
}
