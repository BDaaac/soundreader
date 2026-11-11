import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../storage/repository';
import type { Chapter, Position } from '../core/model';
import { words } from '../core/text';
import type { Analysis } from '../analysis/schema';
import {
  defaults,
  estimateWpm,
  initialState,
  lookAhead,
  schedule,
  type SchedulerState,
  type SchedulerParams,
} from '../audio/scheduler';
import { matchTracks, NullAudioSource } from '../audio/source';
const nullSource = new NullAudioSource();
export function SchedulerPreview({
  chapter,
  position,
  analysis,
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
  const state = useRef<SchedulerState | undefined>(undefined);
  const last = useRef<
    { chapter: number; paragraph: number; at: number } | undefined
  >(undefined);
  const [wpm, setWpm] = useState(position?.wpm ?? params.initialWpm);
  const [reason, setReason] = useState('Нет источника музыки');
  const generation = useRef(0);
  const sceneIndex = Math.max(
    0,
    analysis.scenes.findIndex(
      (s) =>
        (position?.paragraph ?? 0) >= s.start_paragraph &&
        (position?.paragraph ?? 0) <= s.end_paragraph,
    ),
  );
  const scene = analysis.scenes[sceneIndex];
  useEffect(() => {
    if (!position) return;
    const previous = last.current;
    const now = performance.now() / 1000;
    if (
      previous &&
      previous.chapter === position.chapter &&
      previous.paragraph !== position.paragraph &&
      !document.hidden
    ) {
      const advanced =
        position.paragraph > previous.paragraph
          ? chapter.paragraphs
              .slice(previous.paragraph, position.paragraph)
              .reduce((n, p) => n + words(p), 0)
          : -1;
      setWpm((current) => {
        const next = estimateWpm(current, advanced, now - previous.at, params);
        void db.positions.update(position.bookId, { wpm: next });
        return next;
      });
    }
    last.current = {
      chapter: position.chapter,
      paragraph: position.paragraph,
      at: now,
    };
  }, [
    position?.chapter,
    position?.paragraph,
    chapter,
    params,
    position?.bookId,
  ]);
  useEffect(() => {
    const id = ++generation.current;
    let first = true;
    const tick = async () => {
      if (document.hidden) return;
      const sample = {
        now: performance.now() / 1000,
        paragraph: chapter.index * 1000000 + (position?.paragraph ?? 0),
        scene: chapter.index * 100 + sceneIndex,
        affect: scene.affect,
        transition: scene.transition_in.type,
        jumped:
          first &&
          !!state.current &&
          Math.abs(
            state.current.paragraph -
              (chapter.index * 1000000 + (position?.paragraph ?? 0)),
          ) > 20,
      };
      first = false;
      const prior = state.current ?? initialState(sample);
      const result = schedule(prior, sample, params);
      state.current = result.state;
      const remaining = chapter.paragraphs
        .slice(position?.paragraph ?? 0, scene.end_paragraph + 1)
        .reduce((n, p) => n + words(p), 0);
      if (result.switch || lookAhead(remaining, wpm, params).prepare) {
        const q = {
          mood: scene.affect,
          tags: scene.musical_direction.suggested_genres,
          instrumentalOnly: true,
          limit: 1,
        };
        const candidates = matchTracks(q, await nullSource.search(), params);
        if (id === generation.current)
          setReason(
            candidates.length ? 'Переход подготовлен' : 'Нет источника музыки',
          );
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 1000);
    return () => {
      generation.current++;
      clearInterval(timer);
    };
  }, [chapter, position?.paragraph, sceneIndex, scene, params, wpm]);
  return (
    <p className="hint">
      {reason} · Оценка темпа: {Math.round(wpm)} слов/мин
    </p>
  );
}
