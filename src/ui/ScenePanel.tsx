import { AnalysisImport } from './AnalysisImport';
import { musicLabel } from './musicLabels';
import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../storage/repository';
import type { Chapter, Position } from '../core/model';
import { cacheKey } from '../analysis/analyzer';
import {
  defaultAnalysisSettings,
  analysisModel,
  queue,
  type AnalysisSettings,
} from '../analysis/queue';
import { neutralAnalysis, type Analysis } from '../analysis/schema';
import { SchedulerPreview } from './SchedulerPreview';
import { MusicPlayer } from './MusicPlayer';
const moods: Record<string, string> = {
  serene: 'Спокойствие',
  melancholic: 'Меланхолия',
  nostalgic: 'Ностальгия',
  romantic: 'Романтика',
  whimsical: 'Лёгкость',
  mysterious: 'Тайна',
  tense: 'Напряжение',
  ominous: 'Предчувствие',
  dread: 'Тревога',
  epic: 'Эпичность',
  triumphant: 'Триумф',
  frantic: 'Смятение',
  desolate: 'Опустошение',
  ethereal: 'Невесомость',
  gritty: 'Суровость',
};
export function ScenePanel({
  chapters,
  position,
}: {
  chapters: Chapter[];
  position?: Position;
}) {
  const settings = useLiveQuery(
    async () =>
      ((await db.settings.get('analysis'))?.value as AnalysisSettings) ??
      defaultAnalysisSettings,
  );
  const status = useLiveQuery(async () =>
    String((await db.settings.get('analysisStatus'))?.value ?? ''),
  );
  const chapter = chapters[position?.chapter ?? 0];
  const model = analysisModel(settings ?? defaultAnalysisSettings);
  const cached = useLiveQuery(
    () =>
      chapter ? db.analyses.get(cacheKey(chapter.hash, model)) : undefined,
    [chapter?.hash, model],
  );
  const job = useLiveQuery(
    () => (chapter ? db.queue.get(cacheKey(chapter.hash, model)) : undefined),
    [chapter?.hash, model],
  );
  const pending = useLiveQuery(
    () =>
      db.queue
        .where('status')
        .equals('pending')
        .filter(
          (j) =>
            j.bookId === chapter?.bookId &&
            j.model === model &&
            j.priority < 100000,
        )
        .count(),
    [chapter?.bookId, model],
  );
  useEffect(() => {
    if (chapters.length)
      void queue.enqueue(chapters, position?.chapter ?? 0, model);
  }, [chapters, position?.chapter, model]);
  if (!chapter)
    return (
      <aside className="scene-panel">
        <h2>Сцена</h2>
        <p>Откройте главу, чтобы увидеть её настроение.</p>
      </aside>
    );
  const analysis = cached?.data as Analysis | undefined;
  const shown = analysis ?? neutralAnalysis(chapter);
  const scene =
    shown.scenes.find(
      (s) =>
        (position?.paragraph ?? 0) >= s.start_paragraph &&
        (position?.paragraph ?? 0) <= s.end_paragraph,
    ) ?? shown.scenes[0];
  return (
    <aside className="scene-panel">
      <div className="scene-heading">
        <h2>Сцена</h2>
        <span>
          {cached?.source === 'gemini'
            ? 'Gemini'
            : cached
              ? 'Локальный профиль'
              : 'Ожидает анализа'}
        </span>
      </div>
      {job?.status === 'blocked' && (
        <p role="alert">
          {job.failure ??
            'Анализ раздела остановлен. Нажмите «Проанализировать заново».'}
        </p>
      )}
      <AnalysisImport bookId={chapter.bookId} />
      <button onClick={() => void queue.reanalyze(chapter, model)}>
        Проанализировать заново
      </button>
      <h3 className="mood" data-testid="scene-mood">
        {moods[scene.affect.primary_mood]}
      </h3>
      <p className="scene-setting">
        {scene.narrative_context.setting_archetype === 'unknown'
          ? 'Место пока не определено'
          : scene.narrative_context.setting_archetype}
      </p>
      <label className="tension-label">
        Напряжение <strong>{Math.round(scene.affect.tension * 100)}%</strong>
        <meter min="0" max="1" value={scene.affect.tension} />
      </label>
      <p className="hint">
        {analysis
          ? shown.chapter_summary
          : 'Показан нейтральный профиль. Включите анализ сцен и добавьте ключ в настройках.'}
      </p>
      <h3>Музыкальное направление</h3>
      <p>
        {scene.musical_direction.suggested_genres.map(musicLabel).join(', ')}
      </p>
      <p className="hint">
        {scene.musical_direction.lead_instruments.map(musicLabel).join(', ')}
        <br />
        {scene.musical_direction.target_bpm_range.join('–')} уд/мин · без вокала
      </p>
      <details>
        <summary>Все рекомендации модели</summary>
        <pre className="scene-json">
          {JSON.stringify(scene.musical_direction, null, 2)}
        </pre>
      </details>
      <h3>Карта главы</h3>
      <div
        className="soundtrack-map"
        role="img"
        aria-label={shown.scenes
          .map(
            (s) =>
              `${moods[s.affect.primary_mood]}: ${Math.round(s.affect.tension * 100)}%`,
          )
          .join('; ')}
      >
        {shown.scenes.map((s) => (
          <div
            className={s.scene_id === scene.scene_id ? 'active' : ''}
            key={s.scene_id}
            style={{ flex: s.end_paragraph - s.start_paragraph + 1 }}
            title={`${moods[s.affect.primary_mood]} · ${Math.round(s.affect.tension * 100)}%`}
          >
            <span
              style={{ height: `${Math.max(8, s.affect.tension * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <ol className="scene-list">
        {shown.scenes.map((s) => (
          <li key={s.scene_id}>
            {moods[s.affect.primary_mood]}{' '}
            <span>
              ¶ {s.start_paragraph + 1}–{s.end_paragraph + 1}
            </span>
          </li>
        ))}
      </ol>
      <p className="queue-status" role="status">
        {settings?.enabled
          ? status || 'Ожидание очереди'
          : 'Облачный анализ выключен'}
        {settings?.enabled && pending ? ` В очереди: ${pending}.` : ''}
      </p>
      <MusicPlayer
        sceneIndex={shown.scenes.indexOf(scene)}
        chapters={chapters}
        position={position}
        scene={scene}
        model={model}
      />
      <SchedulerPreview
        chapter={chapter}
        position={position}
        analysis={shown}
      />
    </aside>
  );
}
