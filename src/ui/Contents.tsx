import { chapterCount } from './numberLabels';
import { useEffect, useRef, useState, useMemo } from 'react';
import type { Chapter } from '../core/model';
export function Contents({
  chapters,
  current,
  jump,
}: {
  chapters: Chapter[];
  current: number;
  jump: (index: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [top, setTop] = useState(0);
  const rows = useMemo(
    () =>
      chapters.filter((c) =>
        c.title.toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru')),
      ),
    [chapters, query],
  );
  const rowHeight = 60;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const node = ref.current;
      if (node) {
        node.scrollTop = Math.max(0, current * rowHeight - 120);
        setTop(node.scrollTop);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [current]);
  const start = Math.max(0, Math.floor(top / rowHeight) - 4);
  const visible = rows.slice(start, start + 24);
  return (
    <div className="contents">
      <label className="search-field">
        Найти главу
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            ref.current!.scrollTop = 0;
            setTop(0);
          }}
          placeholder="Название главы…"
        />
      </label>
      <p className="hint">{chapterCount(rows.length)}</p>
      <div
        ref={ref}
        className="toc-scroll"
        onScroll={(e) => setTop(e.currentTarget.scrollTop)}
      >
        <nav
          className="toc"
          aria-label="Оглавление"
          style={{ height: rows.length * rowHeight, position: 'relative' }}
        >
          {visible.map((c, i) => (
            <button
              key={c.id}
              aria-label={c.title}
              aria-current={c.index === current ? 'location' : undefined}
              style={{
                position: 'absolute',
                top: (start + i) * rowHeight,
                height: rowHeight,
                left: 0,
                right: 0,
              }}
              onClick={() => jump(c.index)}
            >
              <strong>{c.title}</strong>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
