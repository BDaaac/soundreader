import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Trash2, Pencil } from 'lucide-react';
import type { Annotation, Chapter } from '../core/model';
import { db } from '../storage/repository';
import { Contents } from './Contents';

export function BookPanel({
  chapters,
  current,
  jump,
  go,
}: {
  chapters: Chapter[];
  current: number;
  jump: (index: number) => void;
  go: (annotation: Annotation) => void;
}) {
  const bookId = chapters[0]?.bookId ?? '';
  const annotations =
    useLiveQuery(
      async () =>
        (await db.annotations.where('bookId').equals(bookId).toArray()).sort(
          (a, b) => a.chapter - b.chapter || a.start - b.start,
        ),
      [bookId],
    ) ?? [];
  const [tab, setTab] = useState('contents');
  const [editing, setEditing] = useState<string>();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const run = (fn: () => Promise<unknown>) => {
    void fn().catch(() => setError('Не удалось сохранить изменения.'));
  };
  return (
    <div className="book-panel">
      <div
        className="book-panel-tabs"
        role="tablist"
        aria-label="Панель книги"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            const tabs = ['contents', 'bookmark', 'quote'];
            const next =
              tabs[(tabs.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : 2)) % 3];
            setTab(next);
            (
              e.currentTarget.querySelectorAll('button')[
                tabs.indexOf(next)
              ] as HTMLButtonElement
            ).focus();
          }
        }}
      >
        {[
          ['contents', 'Содержание'],
          ['bookmark', 'Закладки'],
          ['quote', 'Цитаты'],
        ].map(([id, title]) => (
          <button
            role="tab"
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            aria-controls="book-panel-content"
            key={id}
            onClick={() => setTab(id)}
          >
            {title}
            {id !== 'contents' && (
              <small>{annotations.filter((a) => a.kind === id).length}</small>
            )}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <div
        id="book-panel-content"
        role="tabpanel"
        aria-label={
          tab === 'contents'
            ? 'Содержание'
            : tab === 'quote'
              ? 'Цитаты'
              : 'Закладки'
        }
      >
        {tab === 'contents' ? (
          <Contents chapters={chapters} current={current} jump={jump} />
        ) : (
          <>
            {!annotations.some((a) => a.kind === tab) && (
              <p className="annotation-empty">
                {tab === 'quote'
                  ? 'Выделите текст в книге и нажмите «Цитата» или «Заметка».'
                  : 'Нажмите на закладку в правом верхнем углу страницы.'}
              </p>
            )}
            {annotations
              .filter((a) => a.kind === tab)
              .map((a) => (
                <article className="annotation-card" key={a.id}>
                  <button className="annotation-jump" onClick={() => go(a)}>
                    {a.kind === 'quote' ? <q>{a.text}</q> : a.text}
                    <small>
                      {chapters[a.chapter]?.title}{' '}
                      {a.position?.fraction !== undefined
                        ? ` · ${Math.round(a.position.fraction * 100)}%`
                        : ''}
                    </small>
                  </button>
                  {a.note && editing !== a.id && (
                    <p className="annotation-note">
                      <small>Заметка</small>
                      {a.note}
                    </p>
                  )}
                  {editing === a.id && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        run(async () => {
                          await db.annotations.update(a.id, { note });
                          setEditing(undefined);
                        });
                      }}
                    >
                      <label>
                        Заметка к цитате
                        <textarea
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                        />
                      </label>
                      <button type="submit">Сохранить заметку</button>
                      <button
                        type="button"
                        onClick={() => setEditing(undefined)}
                      >
                        Отмена
                      </button>
                    </form>
                  )}
                  <div className="annotation-actions">
                    <button
                      aria-label="Редактировать заметку"
                      onClick={() => {
                        setEditing(a.id);
                        setNote(a.note);
                      }}
                    >
                      <Pencil size={18} aria-hidden="true" />
                    </button>
                    <button
                      aria-label={
                        a.kind === 'quote'
                          ? 'Удалить цитату'
                          : 'Удалить закладку'
                      }
                      onClick={() => {
                        if (
                          window.confirm(
                            a.kind === 'quote'
                              ? 'Удалить цитату и её заметку?'
                              : 'Удалить закладку?',
                          )
                        )
                          run(() => db.annotations.delete(a.id));
                      }}
                    >
                      <Trash2 size={18} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              ))}
          </>
        )}
      </div>
    </div>
  );
}
