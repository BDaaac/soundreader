import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../storage/repository';
import type { Chapter, Position } from '../core/model';
import { words } from '../core/text';
import type { Analysis } from '../analysis/schema';
import {
  defaults,
  estimateWpm,
  type SchedulerParams,
} from '../audio/scheduler';
export function SchedulerPreview({
  chapter,
  position,
}: {
  chapter: Chapter;
  position?: Position;
  analysis: Analysis;
}) {
  const params =
    useLiveQuery(
      async () =>
        ((await db.settings.get('scheduler'))?.value as SchedulerParams) ??
        defaults,
    ) ?? defaults;
  const last = useRef<
    { chapter: number; word: number; at: number } | undefined
  >(undefined);
  const estimate = useRef(position?.wpm ?? params.initialWpm);
  const [wpm, setWpm] = useState(estimate.current);
  useEffect(() => {
    if (!position) return;
    const now = performance.now() / 1000;
    const word =
      chapter.paragraphs
        .slice(0, position.paragraph)
        .reduce((n, p) => n + words(p), 0) +
      words(
        (chapter.paragraphs[position.paragraph] ?? '').slice(
          0,
          position.offset ?? 0,
        ),
      );
    const previous = last.current;
    if (
      previous &&
      previous.chapter === position.chapter &&
      word !== previous.word &&
      !document.hidden
    ) {
      const next = estimateWpm(
        estimate.current,
        word - previous.word,
        now - previous.at,
        params,
      );
      estimate.current = next;
      setWpm(next);
      void db.positions.update(position.bookId, { wpm: next });
    }
    if (
      !previous ||
      word !== previous.word ||
      previous.chapter !== position.chapter
    )
      last.current = { chapter: position.chapter, word, at: now };
  }, [
    position?.chapter,
    position?.paragraph,
    position?.offset,
    position?.bookId,
    chapter,
    params,
  ]);
  return <p className="hint">Оценка темпа: {Math.round(wpm)} слов/мин</p>;
}
