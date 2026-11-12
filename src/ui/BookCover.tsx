import { useEffect, useRef, useState } from 'react';
import type { Book } from '../core/model';
import { db, repository } from '../storage/repository';
interface CoverBook {
  getCover?: () => Promise<Blob | undefined>;
  destroy?: () => void;
}
/** Lazy extraction delegates EPUB and FB2 metadata to the existing parser. */
export function BookCover({ book }: { book: Book }) {
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<string[]>([]);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let disposed = false;
    let blobURL = '';
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void db.chapters
          .where('bookId')
          .equals(book.id)
          .first()
          .then((c) => {
            if (!disposed) setPreview(c?.paragraphs.slice(0, 8) ?? []);
          });
        void (async () => {
          if (book.format === 'txt') return;
          const cached = await repository.setting<Blob | undefined>(
            `cover:${book.id}`,
            undefined,
          );
          let cover = cached;
          if (!cover) {
            await customElements.whenDefined('foliate-view');
            if (disposed) return;
            const parsed = await (
              globalThis as unknown as {
                soundreaderMakeBook: (f: File) => Promise<CoverBook>;
              }
            ).soundreaderMakeBook(await repository.readBytes(book));
            try {
              cover = await parsed.getCover?.();
              if (cover) await repository.setSetting(`cover:${book.id}`, cover);
            } finally {
              parsed.destroy?.();
            }
          }
          if (cover && !disposed) {
            blobURL = URL.createObjectURL(cover);
            setUrl(blobURL);
          }
        })().catch(() => {});
      },
      { rootMargin: '100px' },
    );
    observer.observe(ref.current!);
    return () => {
      disposed = true;
      observer.disconnect();
      if (blobURL) URL.revokeObjectURL(blobURL);
    };
  }, [book]);
  const hue = [...book.title].reduce((n, c) => n + c.charCodeAt(0), 0) % 4;
  return (
    <span
      ref={ref}
      className={`book-cover ${!url && preview.length ? 'first-page' : `cover-${hue}`}`}
      aria-hidden="true"
    >
      {url ? (
        <img src={url} alt="" width="180" height="260" />
      ) : preview.length ? (
        <>
          <strong>{book.title}</strong>
          {preview.map((text, i) => (
            <p key={i}>{text}</p>
          ))}
        </>
      ) : (
        <>
          <small>{book.author || 'SoundReader'}</small>
          <strong>{book.title}</strong>
          <span className="cover-rule" />
          <em>{book.format.toUpperCase()}</em>
        </>
      )}
    </span>
  );
}
