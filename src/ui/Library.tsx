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
  Menu,
  Star,
  Clock,
  CheckCheck,
  LibraryBig,
  Users,
  Tags,
  Layers,
  RotateCcw,
  Settings2,
} from 'lucide-react';
import type { Book } from '../core/model';
import { db, repository } from '../storage/repository';
import { library, fileSize } from '../storage/library';
import { Sheet } from './Sheet';
import { chapterCount } from './numberLabels';
import { BookCover } from './BookCover';

const sections = [
  ['reading', 'Читаю сейчас', BookOpen],
  ['all', 'Все книги', LibraryBig],
  ['favourite', 'Избранное', Star],
  ['planned', 'Буду читать', Clock],
  ['done', 'Прочитано', CheckCheck],
  ['authors', 'Авторы', Users],
  ['series', 'Серии', Layers],
  ['collections', 'Коллекции', LibraryBig],
  ['formats', 'Форматы', Tags],
  ['trash', 'Корзина', Trash2],
] as const;
const sorts = [
  ['recent', 'Последние открытые'],
  ['title', 'По названию'],
  ['author', 'По автору'],
  ['progress', 'По прогрессу'],
  ['added', 'Сначала новые'],
] as const;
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
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const long = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(false);
  const [section, setSection] = useState('all');
  const [group, setGroup] = useState('');
  const [list, setList] = useState(true);
  const [sort, setSort] = useState('recent');
  const [menu, setMenu] = useState<'sort' | 'app' | 'drawer'>();
  const [selected, setSelected] = useState<Book>();
  const [collectBook, setCollectBook] = useState<Book>();
  const [editCollection, setEditCollection] = useState<string>();
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [error, setError] = useState('');
  const positions = useLiveQuery(() => db.positions.toArray()) ?? [];
  const collections = useLiveQuery(() => db.collections.toArray()) ?? [];
  const annotations = useLiveQuery(() => db.annotations.toArray()) ?? [];
  const completed =
    useLiveQuery(
      async () =>
        ((await db.settings.get('completedBooks'))?.value as string[]) ?? [],
    ) ?? [];
  const active = books.filter((b) => !b.deletedAt);
  const progress = (b: Book) =>
    completed.includes(b.id)
      ? 100
      : Math.min(
          99,
          Math.round(
            (positions.find((p) => p.bookId === b.id)?.fraction ?? 0) * 100,
          ),
        );
  const matches = (b: Book, key: string) =>
    key === 'trash'
      ? !!b.deletedAt
      : !b.deletedAt &&
        (key === 'all' ||
          key === 'authors' ||
          key === 'series' ||
          key === 'formats' ||
          key === 'collections' ||
          (key === 'reading' &&
            positions.some((p) => p.bookId === b.id) &&
            !completed.includes(b.id)) ||
          (key === 'favourite' && b.favourite) ||
          (key === 'planned' && b.planned) ||
          (key === 'done' && completed.includes(b.id)));
  const grouped = ['authors', 'series', 'formats', 'collections'].includes(
    section,
  );
  const groups =
    section === 'collections'
      ? collections.map((c) => ({
          id: c.id,
          name: c.name,
          count: active.filter((b) => c.bookIds.includes(b.id)).length,
        }))
      : [
          ...new Set(
            active.map((b) =>
              section === 'authors'
                ? b.author || 'Неизвестен'
                : section === 'series'
                  ? b.series || ''
                  : b.format.toUpperCase(),
            ),
          ),
        ]
          .filter(Boolean)
          .sort()
          .map((name) => ({
            id: name,
            name,
            count: active.filter(
              (b) =>
                (section === 'authors'
                  ? b.author || 'Неизвестен'
                  : section === 'series'
                    ? b.series
                    : b.format.toUpperCase()) === name,
            ).length,
          }));
  const shown = books
    .filter(
      (b) =>
        matches(b, section) &&
        `${b.title} ${b.author}`
          .toLocaleLowerCase('ru')
          .includes(query.toLocaleLowerCase('ru')) &&
        (!group ||
          (section === 'collections'
            ? collections.find((c) => c.id === group)?.bookIds.includes(b.id)
            : (section === 'authors'
                ? b.author || 'Неизвестен'
                : section === 'series'
                  ? b.series
                  : b.format.toUpperCase()) === group)),
    )
    .sort((a, b) =>
      sort === 'title'
        ? a.title.localeCompare(b.title, 'ru')
        : sort === 'author'
          ? a.author.localeCompare(b.author, 'ru')
          : sort === 'progress'
            ? progress(b) - progress(a)
            : sort === 'added'
              ? b.importedAt - a.importedAt
              : (positions.find((p) => p.bookId === b.id)?.updatedAt ??
                  b.importedAt) -
                (positions.find((p) => p.bookId === a.id)?.updatedAt ??
                  a.importedAt),
    );
  const run = (action: () => Promise<unknown>) => {
    void action().catch((e: unknown) =>
      setError(
        e instanceof Error ? e.message : 'Не удалось сохранить изменения.',
      ),
    );
  };
  const toggleDone = (b: Book) =>
    run(() =>
      repository.setSetting(
        'completedBooks',
        completed.includes(b.id)
          ? completed.filter((id) => id !== b.id)
          : [...completed, b.id],
      ),
    );
  const choose = (b: Book) => {
    setSelected(b);
    setConfirm(false);
  };
  const navigate = (id: string) => {
    setSection(id);
    setGroup('');
    setMenu(undefined);
  };
  const currentTitle =
    groups.find((g) => g.id === group)?.name ||
    sections.find(([id]) => id === section)?.[1] ||
    'Библиотека';
  return (
    <main
      className="library library-v2"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void add(e.dataTransfer.files[0]);
      }}
    >
      <header className="library-bar">
        <button
          className="icon-button"
          aria-label="Разделы библиотеки"
          onClick={() => setMenu('drawer')}
        >
          <Menu aria-hidden="true" />
        </button>
        <h1>{section === 'all' ? 'Библиотека' : currentTitle}</h1>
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
          onClick={settings}
        >
          <MoreVertical aria-hidden="true" />
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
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
      <div className="library-meta">
        <span>
          {group ? (
            <button onClick={() => setGroup('')}>
              Все {section === 'collections' ? 'коллекции' : 'группы'}
            </button>
          ) : (
            `Книг: ${shown.length}`
          )}
        </span>
        <button
          className="icon-button"
          aria-label={list ? 'Показать сеткой' : 'Показать списком'}
          onClick={() => setList(!list)}
        >
          {list ? <Grid2X2 aria-hidden="true" /> : <List aria-hidden="true" />}
        </button>
      </div>
      {section === 'collections' && (
        <button
          className="collection-create"
          onClick={() => {
            setEditCollection('new');
            setName('');
          }}
        >
          <Plus size={18} aria-hidden="true" />
          Создать коллекцию
        </button>
      )}
      {grouped && !group ? (
        <div className="group-list">
          {groups.map((g) => (
            <div key={g.id}>
              <button onClick={() => setGroup(g.id)}>
                {g.name}
                <span>{g.count}</span>
              </button>
              {section === 'collections' && (
                <button
                  aria-label={`Изменить коллекцию: ${g.name}`}
                  onClick={() => {
                    setName(g.name);
                    setEditCollection(g.id);
                  }}
                >
                  <MoreVertical aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          {!groups.length && (
            <p className="empty">
              Пока нет{' '}
              {section === 'collections'
                ? 'коллекций. Создайте первую и добавьте книги.'
                : 'групп.'}
            </p>
          )}
        </div>
      ) : shown.length ? (
        <div className={`books ${list ? 'books-list' : ''}`}>
          {shown.map((b) => (
            <article className="book-card" key={b.id}>
              <button
                className="book-open"
                aria-label={`Читать: ${b.title}`}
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
                onClick={() => {
                  if (!long.current) {
                    if (b.deletedAt) choose(b);
                    else open(b);
                  }
                  long.current = false;
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  choose(b);
                }}
              >
                <BookCover book={b} />
                <div className="book-caption">
                  <strong>{b.title}</strong>
                  <small>{b.author || 'Неизвестен'}</small>
                  <small>
                    {b.format.toUpperCase()} · {fileSize(b.fileSize)} ·{' '}
                    {progress(b)}%
                  </small>
                  <span className="book-progress">
                    <span style={{ width: `${progress(b)}%` }} />
                  </span>
                </div>
              </button>
              <div className="book-quick-actions">
                {b.deletedAt ? (
                  <button
                    aria-label={`Восстановить: ${b.title}`}
                    onClick={() => run(() => library.restore(b.id))}
                  >
                    <RotateCcw aria-hidden="true" />
                    Восстановить
                  </button>
                ) : (
                  <>
                    <button
                      title="Избранное"
                      aria-label={`Избранное: ${b.title}`}
                      aria-pressed={!!b.favourite}
                      onClick={() =>
                        run(() =>
                          db.books.update(b.id, { favourite: !b.favourite }),
                        )
                      }
                    >
                      <Star aria-hidden="true" />
                    </button>
                    <button
                      title="Буду читать"
                      aria-label={`Буду читать: ${b.title}`}
                      aria-pressed={!!b.planned}
                      onClick={() =>
                        run(() =>
                          db.books.update(b.id, { planned: !b.planned }),
                        )
                      }
                    >
                      <Clock aria-hidden="true" />
                    </button>
                    <button
                      title="Прочитано"
                      aria-label={`Прочитано: ${b.title}`}
                      aria-pressed={completed.includes(b.id)}
                      onClick={() => toggleDone(b)}
                    >
                      <CheckCheck aria-hidden="true" />
                    </button>
                    <button
                      title="В коллекцию"
                      aria-pressed={collections.some((c) =>
                        c.bookIds.includes(b.id),
                      )}
                      aria-label={`В коллекцию: ${b.title}`}
                      onClick={() => setCollectBook(b)}
                    >
                      <LibraryBig aria-hidden="true" />
                    </button>
                  </>
                )}
                <button
                  title="О книге и действия"
                  aria-label={`Меню книги: ${b.title}`}
                  onClick={() => choose(b)}
                >
                  <MoreVertical aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty">
          <BookOpen size={44} aria-hidden="true" />
          <h2>
            {books.length ? 'Здесь пока нет книг' : 'С какой истории начнём?'}
          </h2>
          <p>
            {books.length
              ? 'Измените поиск или выберите другой раздел.'
              : 'Добавьте книгу, устройтесь поудобнее. Всё для чтения уже здесь.'}
          </p>
          <span className="hint">
            EPUB · FB2 · FB2.ZIP · MOBI · AZW3 · CBZ · TXT
          </span>
          <p className="hint">Книги хранятся на этом устройстве</p>
        </div>
      )}
      {section === 'trash' && shown.length > 0 && (
        <button className="danger" onClick={() => setEmpty(true)}>
          Очистить корзину
        </button>
      )}
      <label className="fab file-button">
        <Plus aria-hidden="true" />
        <span>{busy ? 'Добавляем…' : 'Добавить книгу'}</span>
        <input
          aria-label="Добавить книгу"
          type="file"
          accept=".epub,.fb2,.fb2.zip,.mobi,.azw3,.cbz,.txt"
          disabled={busy}
          onChange={(e) => {
            void add(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      {menu && (
        <Sheet
          title={
            menu === 'drawer'
              ? 'Разделы библиотеки'
              : menu === 'sort'
                ? 'Сортировка книг'
                : 'Меню библиотеки'
          }
          close={() => setMenu(undefined)}
          full={menu === 'drawer'}
          drawer={menu === 'drawer'}
        >
          <div
            className={menu === 'drawer' ? 'library-drawer' : 'menu-actions'}
          >
            {menu === 'drawer' ? (
              <>
                {sections
                  .filter(
                    ([id]) => id !== 'series' || active.some((b) => b.series),
                  )
                  .map(([id, title, Icon]) => (
                    <button
                      key={id}
                      aria-pressed={section === id}
                      onClick={() => navigate(id)}
                    >
                      <Icon aria-hidden="true" />
                      <span>{title}</span>
                      <small>
                        {id === 'collections'
                          ? collections.length
                          : id === 'authors'
                            ? new Set(active.map((b) => b.author)).size
                            : id === 'series'
                              ? new Set(
                                  active.map((b) => b.series).filter(Boolean),
                                ).size
                              : id === 'formats'
                                ? new Set(active.map((b) => b.format)).size
                                : books.filter((b) => matches(b, id)).length}
                      </small>
                    </button>
                  ))}
                <button
                  onClick={() => {
                    setMenu(undefined);
                    settings();
                  }}
                >
                  <Settings2 aria-hidden="true" />
                  <span>Настройки</span>
                </button>
              </>
            ) : menu === 'sort' ? (
              sorts.map(([id, title]) => (
                <button
                  key={id}
                  aria-pressed={sort === id}
                  onClick={() => {
                    setSort(id);
                    setMenu(undefined);
                  }}
                >
                  {sort === id ? '✓ ' : ''}
                  {title}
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
                {selected.format.toUpperCase()} · {fileSize(selected.fileSize)}{' '}
                · {chapterCount(selected.chapterCount)}
              </p>
            </div>
          </div>
          {!selected.deletedAt && (
            <button className="primary" onClick={() => open(selected)}>
              Читать
            </button>
          )}
          <h3>О чтении</h3>
          <dl className="book-facts">
            <dt>Прочитано</dt>
            <dd>{progress(selected)}%</dd>
            <dt>Время чтения</dt>
            <dd>
              {Math.floor(
                (books.find((b) => b.id === selected.id)?.readingSeconds ?? 0) /
                  60,
              )}{' '}
              мин
            </dd>
            <dt>Сеансы чтения</dt>
            <dd>
              {books.find((b) => b.id === selected.id)?.readingSessions ?? 0}
            </dd>
            <dt>Перелистано страниц</dt>
            <dd>{books.find((b) => b.id === selected.id)?.pagesRead ?? 0}</dd>
            <dt>Серия</dt>
            <dd>{selected.series || 'Не указана'}</dd>
            <dt>Сохранённые цитаты</dt>
            <dd>
              {
                annotations.filter(
                  (a) => a.bookId === selected.id && a.kind === 'quote',
                ).length
              }
            </dd>
            <dt>Закладки</dt>
            <dd>
              {
                annotations.filter(
                  (a) => a.bookId === selected.id && a.kind === 'bookmark',
                ).length
              }
            </dd>
          </dl>
          <div className="menu-actions">
            {selected.deletedAt ? (
              <button
                onClick={() =>
                  run(async () => {
                    await library.restore(selected.id);
                    setSelected(undefined);
                  })
                }
              >
                Восстановить книгу
              </button>
            ) : (
              <>
                <button
                  onClick={() => {
                    toggleDone(selected);
                    setSelected(undefined);
                  }}
                >
                  {completed.includes(selected.id)
                    ? 'Вернуть в непрочитанные'
                    : 'Отметить прочитанной'}
                </button>
                {confirm ? (
                  <>
                    <p>
                      Переместить «{selected.title}» в корзину? Её можно будет
                      восстановить.
                    </p>
                    <button
                      className="danger"
                      onClick={() =>
                        run(async () => {
                          await library.trash(selected.id);
                          setSelected(undefined);
                        })
                      }
                    >
                      Удалить книгу
                    </button>
                    <button onClick={() => setConfirm(false)}>
                      Оставить книгу
                    </button>
                  </>
                ) : (
                  <button
                    className="danger quiet"
                    onClick={() => setConfirm(true)}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                    Удалить книгу
                  </button>
                )}
              </>
            )}
          </div>
        </Sheet>
      )}
      {collectBook && (
        <Sheet title="В коллекцию" close={() => setCollectBook(undefined)}>
          <p>{collectBook.title}</p>
          {collections.map((c) => (
            <label className="check" key={c.id}>
              <input
                type="checkbox"
                checked={c.bookIds.includes(collectBook.id)}
                onChange={() =>
                  run(() => library.membership(c.id, collectBook.id))
                }
              />
              {c.name}
            </label>
          ))}
          <label>
            Новая коллекция
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button
            disabled={!name.trim()}
            onClick={() =>
              run(async () => {
                const id = await library.collection(name);
                await library.membership(id, collectBook.id);
                setName('');
              })
            }
          >
            Создать и добавить
          </button>
        </Sheet>
      )}
      {editCollection && (
        <Sheet title="Коллекция" close={() => setEditCollection(undefined)}>
          <label>
            Название коллекции
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button
            disabled={!name.trim()}
            onClick={() =>
              run(async () => {
                await library.collection(
                  name,
                  editCollection === 'new' ? undefined : editCollection,
                );
                setEditCollection(undefined);
              })
            }
          >
            Сохранить коллекцию
          </button>
          {editCollection !== 'new' && (
            <button
              className="danger"
              onClick={() =>
                run(async () => {
                  if (
                    !window.confirm(
                      'Удалить коллекцию? Книги останутся в библиотеке.',
                    )
                  )
                    return;
                  await db.collections.delete(editCollection);
                  setEditCollection(undefined);
                  setGroup('');
                })
              }
            >
              Удалить коллекцию (книги останутся)
            </button>
          )}
        </Sheet>
      )}
      {empty && (
        <Sheet title="Очистить корзину?" close={() => setEmpty(false)}>
          <p>
            Файлы, закладки и цитаты книг в корзине будут удалены без
            возможности восстановления.
          </p>
          <button
            className="danger"
            onClick={() =>
              run(async () => {
                for (const b of books.filter((b) => b.deletedAt))
                  await library.purge(b.id);
                setEmpty(false);
              })
            }
          >
            Удалить навсегда
          </button>
          <button onClick={() => setEmpty(false)}>Отмена</button>
        </Sheet>
      )}
    </main>
  );
}
