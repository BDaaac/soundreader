import { musicLabel } from './musicLabels';
import { useEffect, useSyncExternalStore } from 'react';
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
import { MusicPlayer } from './MusicPlayer';
import { music } from '../music/controller';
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
  settingsLink,
}: {
  chapters: Chapter[];
  position?: Position;
  settingsLink: (section?: string) => void;
}) {
  const settings = useLiveQuery(
    async () =>
      ((await db.settings.get('analysis'))?.value as AnalysisSettings) ??
      defaultAnalysisSettings,
  );
  const sound = useSyncExternalStore(music.subscribe, music.getSnapshot);
  const chapter = chapters[position?.chapter ?? 0];
  const model = analysisModel(settings ?? defaultAnalysisSettings);
  const cached = useLiveQuery(
    () =>
      chapter ? db.analyses.get(cacheKey(chapter.hash, model)) : undefined,
    [chapter?.hash, model],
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
  // Album mode keeps one layout across chapters so the player never remounts (and pauses).
  if (sound.mapped)
    return (
      <aside className="scene-panel">
        <MusicPlayer
          sceneIndex={0}
          chapters={chapters}
          position={position}
          scene={scene}
          model={model}
        />
        <button className="settings-row" onClick={() => settingsLink('music')}>
          Настройки музыки
        </button>
      </aside>
    );
  if (!analysis)
    return (
      <aside className="scene-panel">
        <div className="scene-empty">
          <h3>Сцена ещё не проанализирована</h3>
          <p>
            Анализ определяет настроение, напряжение и подходящее музыкальное
            сопровождение.
          </p>
          <button className="primary" onClick={() => settingsLink('analysis')}>
            Настроить анализ
          </button>
        </div>
        <MusicPlayer
          sceneIndex={0}
          chapters={chapters}
          position={position}
          scene={scene}
          model={model}
        />
        <button className="settings-row" onClick={() => settingsLink('music')}>
          Настройки музыки и анализа
        </button>
      </aside>
    );
  return (
    <aside className="scene-panel">
      <div className="scene-heading">
        <span>
          {cached?.source === 'gemini'
            ? 'Gemini'
            : cached
              ? 'Локальный профиль'
              : 'Ожидает анализа'}
        </span>
      </div>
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

      {shown.scenes.length >= 2 && (
        <>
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
        </>
      )}
      <MusicPlayer
        sceneIndex={shown.scenes.indexOf(scene)}
        chapters={chapters}
        position={position}
        scene={scene}
        model={model}
      />
      <button onClick={() => settingsLink('music')}>
        Настройки музыки и анализа
      </button>
    </aside>
  );
}
