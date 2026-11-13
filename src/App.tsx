import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, repository } from './storage/repository';
import type { Book } from './core/model';
import { importBook } from './import/importBook';
import { Settings } from './ui/Settings';
import { Library } from './ui/Library';
import { Reading } from './ui/Reading';
import {
  readingDefaults,
  themeColors,
  type ReadingPreferences,
} from './ui/preferences';
import { startQueue } from './analysis/queue';
import { cleanupMusicImports } from './ui/importMusic';
import { consumeDialogHistory } from './ui/dialogHistory';
export function App() {
  const books =
    useLiveQuery(() => db.books.orderBy('importedAt').reverse().toArray()) ??
    [];
  const [book, setBook] = useState<Book>();
  const [settings, setSettings] = useState<string | false>(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState(readingDefaults);
  const [loaded, setLoaded] = useState(false);
  useEffect(startQueue, []);
  useEffect(() => {
    void cleanupMusicImports().catch(() => {});
  }, []);
  useEffect(() => {
    void (async () => {
      const saved = await repository.setting<Partial<ReadingPreferences>>(
        'reader',
        {},
      );
      setPrefs({ ...readingDefaults, ...saved });
      const last = await repository.setting('lastBook', '');
      if (last) {
        const restored = await db.books.get(last);
        if (restored && !restored.deletedAt) {
          setBook(restored);
          if (!history.state?.reader) {
            history.replaceState({}, '');
            history.pushState({ reader: last }, '');
          } else history.replaceState({ reader: last }, '');
        }
      }
      setLoaded(true);
    })().catch(() => {
      setError('Не удалось прочитать библиотеку. Перезагрузите приложение.');
      setLoaded(true);
    });
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', themeColors[prefs.theme]);
  }, [prefs.theme]);
  const change = (value: ReadingPreferences) => {
    setPrefs(value);
    void repository
      .setSetting('reader', value)
      .catch(() => setError('Не удалось сохранить оформление.'));
  };
  useEffect(() => {
    const back = (event: PopStateEvent) => {
      if (book && event.state?.reader !== book.id) {
        setBook(undefined);
        void repository.setSetting('lastBook', '');
      }
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [book]);
  const open = (b: Book) => {
    if (consumeDialogHistory()) history.replaceState({ reader: b.id }, '');
    else history.pushState({ reader: b.id }, '');
    setError('');
    setBook(b);
    void repository.setSetting('lastBook', b.id);
  };
  const home = () => {
    const modal = consumeDialogHistory();
    if (history.state?.reader) history.go(modal ? -2 : -1);
    else history.replaceState({}, '');
    setBook(undefined);
    setError('');
    void repository.setSetting('lastBook', '');
  };
  async function add(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      open(await importBook(file));
    } catch (e) {
      setError(
        e instanceof DOMException
          ? 'Локальное хранилище недоступно. Проверьте свободное место и разрешения браузера.'
          : e instanceof Error
            ? e.message
            : 'Не удалось добавить книгу.',
      );
    } finally {
      setBusy(false);
    }
  }
  const addRef = useRef(add);
  addRef.current = add;
  useEffect(() => {
    if (!loaded) return;
    const params = new URLSearchParams(location.search);
    const shared = params.get('shared');
    if (shared && /^[a-f0-9-]+$/.test(shared)) {
      history.replaceState(history.state, '', location.pathname);
      void (async () => {
        const cache = await caches.open('soundreader-shared-books');
        const url = new URL(`shared-${shared}`, location.href);
        const response = await cache.match(url);
        if (!response) throw new Error();
        const file = new File(
          [await response.blob()],
          decodeURIComponent(
            response.headers.get('X-Book-Name') || 'book.epub',
          ),
        );
        await addRef.current(file);
        await cache.delete(url);
      })().catch(() =>
        setError(
          'Не удалось получить книгу из меню «Поделиться». Добавьте файл из библиотеки.',
        ),
      );
    }
    const launch = (
      window as unknown as {
        launchQueue?: {
          setConsumer: (
            fn: (params: { files: FileSystemFileHandle[] }) => void,
          ) => void;
        };
      }
    ).launchQueue;
    launch?.setConsumer((params) => {
      void (async () => {
        for (const handle of params.files)
          await addRef.current(await handle.getFile());
      })().catch(() => setError('Не удалось открыть переданный файл.'));
    });
  }, [loaded]);
  return (
    <div className={`app theme-${prefs.theme}`}>
      {error && (
        <div role="alert" className="error">
          {error}
          <button aria-label="Закрыть сообщение" onClick={() => setError('')}>
            ×
          </button>
        </div>
      )}
      {!loaded ? (
        <p role="status">Открываем библиотеку…</p>
      ) : book ? (
        <Reading
          key={book.id}
          book={book}
          onError={setError}
          home={home}
          settings={(section = '') => setSettings(section)}
          prefs={prefs}
          change={change}
        />
      ) : (
        <Library
          books={books}
          open={open}
          add={add}
          busy={busy}
          settings={() => setSettings('')}
        />
      )}
      {settings !== false && (
        <Settings
          initialSection={settings}
          close={() => setSettings(false)}
          book={book}
          prefs={prefs}
          change={change}
        />
      )}
    </div>
  );
}
