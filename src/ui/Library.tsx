import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownWideNarrow,
  BookOpen,
  Grid2X2,
  List,
  MoreVertical,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { Book } from '../core/model';
import { db, repository } from '../storage/repository';
import { Sheet } from './Sheet';
import { BookCover } from './BookCover';

export function Library({
  books,
  open,
  add,
  busy,
  settings,
}: {
  books: Book[];
  open: (book: Book) => void;
  add: (file?: File) => Promise<void>;
  busy: boolean;
  settings: () => void;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(false);
  const [tab, setTab] = useState('all');
  const [list, setList] = useState(false);
  const [sort, setSort] = useState(false);
  const [menu, setMenu] = useState<'sort' | 'app'>();
  const [selected, setSelected] = useState<Book>();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const positions = useLiveQuery(() => db.positions.toArray()) ?? [];
  const completed =
    useLiveQuery(
      async () =>
        ((await db.settings.get('completedBooks'))?.value as string[]) ?? [],
    ) ?? [];
  const shown = books
    .filter(
      (b) =>
        `${b.title} ${b.author}`
          .toLocaleLowerCase('ru')
          .includes(query.toLocaleLowerCase('ru')) &&
        (tab === 'all' ||
          (tab === 'done'
            ? completed.includes(b.id)
            : positions.some((p) => p.bookId === b.id) &&
              !completed.includes(b.id))),
    )
    .sort((a, b) =>
      sort ? a.title.localeCompare(b.title, 'ru') : b.importedAt - a.importedAt,
    );
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const long = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const choose = (b: Book) => {
    setSelected(b);
    setConfirm(false);
    setError('');
  };
  async function remove(b: Book) {
    try {
      await db.transaction(
        'rw',
        [db.books, db.chapters, db.positions, db.queue, db.scenes, db.settings],
        async () => {
          await db.books.delete(b.id);
          await db.chapters.where('bookId').equals(b.id).delete();
          await db.positions.delete(b.id);
          await db.queue.where('bookId').equals(b.id).delete();
          await db.scenes.where('bookId').equals(b.id).delete();
          await db.settings.bulkDelete([
            `cover:${b.id}`,
            `palette:${b.id}`,
            `played:${b.id}`,
          ]);
          await repository.setSetting(
            'completedBooks',
            completed.filter((id) => id !== b.id),
          );
        },
      );
      localStorage.removeItem(`soundreader:position:${b.id}`);
      await repository.removeBytes(b.id);
      setSelected(undefined);
    } catch {
      setError('Не удалось удалить книгу. Попробуйте ещё раз.');
    }
  }
  return (
    <main
      className="library"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void add(e.dataTransfer.files[0]);
      }}
    >
      <header className="library-bar">
        <h1>Библиотека</h1>
        <button
          className="icon-button"
          aria-label="Поиск книг"
          aria-expanded={search}
          onClick={() => setSearch(!search)}
        >
          <Search aria-hidden="true" />
        </button>
        <button
          className="icon-button"
          aria-label="Сортировка книг"
          onClick={() => setMenu('sort')}
        >
          <ArrowDownWideNarrow aria-hidden="true" />
        </button>
        <button
          className="icon-button"
          aria-label="Меню библиотеки"
          onClick={() => setMenu('app')}
        >
          <MoreVertical aria-hidden="true" />
        </button>
      </header>
      {search && (
        <label className="search-field">
          Поиск в библиотеке
          <input
            type="search"
            placeholder="Название или автор…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      <div className="library-tabs" role="group" aria-label="Раздел библиотеки">
        {[
          ['all', 'Все книги'],
          ['reading', 'Читаю'],
          ['done', 'Прочитано'],
        ].map(([id, title]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {title}
          </button>
        ))}
      </div>
      <div className="library-meta">
        <span>
          {shown.length ? `Книг: ${shown.length}` : 'Ваша личная полка'}
        </span>
        <button
          className="icon-button"
          aria-label={list ? 'Показать сеткой' : 'Показать списком'}
          onClick={() => setList(!list)}
        >
          {list ? <Grid2X2 aria-hidden="true" /> : <List aria-hidden="true" />}
        </button>
      </div>
      {shown.length ? (
        <div className={`books ${list ? 'books-list' : ''}`}>
          {shown.map((b) => {
            const p = positions.find((p) => p.bookId === b.id);
            const progress = completed.includes(b.id)
              ? 100
              : Math.min(
                  99,
                  Math.round(
                    (p?.fraction ?? (p?.chapter ?? 0) / b.chapterCount) * 100,
                  ),
                );
            return (
              <article className="book-card" key={b.id}>
                <button
                  className="book-open"
                  onPointerDown={() => {
                    long.current = false;
                    timer.current = setTimeout(() => {
                      long.current = true;
                      choose(b);
                    }, 550);
                  }}
                  onPointerUp={() => clearTimeout(timer.current)}
                  onPointerCancel={() => clearTimeout(timer.current)}
                  onPointerLeave={() => clearTimeout(timer.current)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    choose(b);
                  }}
                  onClick={() => {
                    if (!long.current) open(b);
                    long.current = false;
                  }}
                  aria-label={`Читать: ${b.title}`}
                >
                  <BookCover book={b} />
                  <div className="book-caption">
                    <strong>{b.title}</strong>
                    <small>{b.author || 'Автор не указан'}</small>
                    <span className="book-progress">
                      <span style={{ width: `${progress}%` }} />
                    </span>
                    <span className="book-percent">
                      {progress ? `${progress}% прочитано` : 'Ещё не открыта'}
                    </span>
                  </div>
                </button>
                <button
                  className="book-menu icon-button"
                  aria-label={`Меню книги: ${b.title}`}
                  onClick={() => choose(b)}
                >
                  <MoreVertical aria-hidden="true" />
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <div className="empty-cover">
            <BookOpen size={44} strokeWidth={1.3} aria-hidden="true" />
          </div>
          <h2>
            {books.length ? 'Здесь пока нет книг' : 'С какой истории начнём?'}
          </h2>
          <p>
            {books.length
              ? 'Измените поиск или выберите другой раздел.'
              : 'Добавьте книгу, устройтесь поудобнее. Всё для чтения уже здесь.'}
          </p>
          <span className="hint">EPUB · FB2 · TXT</span>
          <p className="hint">Книги хранятся на этом устройстве</p>
        </div>
      )}
      <label className="fab file-button">
        <Plus aria-hidden="true" />
        <span>{busy ? 'Добавляем…' : 'Добавить книгу'}</span>
        <input
          aria-label="Добавить книгу"
          type="file"
          accept=".epub,.fb2,.txt"
          disabled={busy}
          onChange={(e) => {
            void add(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      {menu && (
        <Sheet
          title={menu === 'sort' ? 'Сортировка книг' : 'Меню библиотеки'}
          close={() => setMenu(undefined)}
        >
          <div className="menu-actions">
            {menu === 'sort' ? (
              [false, true].map((value) => (
                <button
                  key={String(value)}
                  aria-pressed={sort === value}
                  onClick={() => {
                    setSort(value);
                    setMenu(undefined);
                  }}
                >
                  {sort === value ? '✓ ' : ''}
                  {value ? 'По названию' : 'Сначала новые'}
                </button>
              ))
            ) : (
              <button
                onClick={() => {
                  setMenu(undefined);
                  settings();
                }}
              >
                Настройки
              </button>
            )}
          </div>
        </Sheet>
      )}
      {selected && (
        <Sheet title="О книге" close={() => setSelected(undefined)}>
          <div className="book-details">
            <BookCover book={selected} />
            <div>
              <h3>{selected.title}</h3>
              <p>{selected.author || 'Автор не указан'}</p>
              <p className="hint">
                {selected.format.toUpperCase()} · {selected.chapterCount} глав
              </p>
            </div>
          </div>
          <div className="menu-actions">
            <button onClick={() => open(selected)}>Открыть книгу</button>
            <button
              onClick={() => {
                void repository.setSetting(
                  'completedBooks',
                  completed.includes(selected.id)
                    ? completed.filter((id) => id !== selected.id)
                    : [...completed, selected.id],
                );
                setSelected(undefined);
              }}
            >
              {completed.includes(selected.id)
                ? 'Вернуть в непрочитанные'
                : 'Отметить прочитанной'}
            </button>
            {confirm ? (
              <>
                <p>Удалить «{selected.title}» с этого устройства?</p>
                <button
                  className="danger"
                  onClick={() => void remove(selected)}
                >
                  Удалить книгу
                </button>
                <button onClick={() => setConfirm(false)}>
                  Оставить книгу
                </button>
              </>
            ) : (
              <button onClick={() => setConfirm(true)}>
                <Trash2 size={18} aria-hidden="true" />
                Удалить…
              </button>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </Sheet>
      )}
    </main>
  );
}
