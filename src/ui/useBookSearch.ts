import { useEffect, useRef, useState } from 'react';
import type { Chapter } from '../core/model';
type Result = { chapter: Chapter; excerpt?: string };
/** Debounced, cancellable scan; yield every 8ms, including initial case folding. */
export function useBookSearch(
  chapters: Chapter[],
  query: string,
  enabled: boolean,
) {
  const cache = useRef(new WeakMap<Chapter, string[]>());
  const [results, setResults] = useState<Result[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const needle = query.trim().toLocaleLowerCase('ru');
    setResults([]);
    setSearching(enabled && needle.length >= 2);
    const timer = setTimeout(() => {
      if (!enabled || needle.length < 2) return;
      void (async () => {
        const found: Result[] = [];
        let deadline = performance.now() + 8;
        for (const chapter of chapters) {
          let excerpt: string | undefined;
          const folded = cache.current.get(chapter) ?? [];
          cache.current.set(chapter, folded);
          for (let i = 0; i < chapter.paragraphs.length; i++) {
            if (performance.now() >= deadline) {
              await new Promise((resolve) => setTimeout(resolve, 0));
              if (cancelled) return;
              deadline = performance.now() + 8;
            }
            folded[i] ??= chapter.paragraphs[i].toLocaleLowerCase('ru');
            if (folded[i].includes(needle)) {
              excerpt = chapter.paragraphs[i];
              break;
            }
          }
          if (excerpt || chapter.title.toLocaleLowerCase('ru').includes(needle))
            found.push({ chapter, excerpt });
          if (found.length === 60) break;
        }
        if (!cancelled) {
          setResults(found);
          setSearching(false);
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [chapters, query, enabled]);
  return { results, searching };
}
