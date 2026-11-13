import { useDialogHistory } from './dialogHistory';
import { musicLabel } from './musicLabels';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { words } from '../core/text';
import type { Chapter, Position, Book } from '../core/model';
import type { Analysis, Scene } from '../analysis/schema';
import { cacheKey } from '../analysis/analyzer';
import { db, repository } from '../storage/repository';
import { buildDemand, type Demand } from '../music/demand';
import { music } from '../music/controller';
import { musicLibrary } from '../music/library';
import { playbackDefaults, type PlaybackSettings } from '../music/engine';
import { defaults, type SchedulerParams } from '../audio/scheduler';
import { chooseTrack, type Palette } from '../music/matcher';
import { entityKey } from '../music/contract';
export function MusicPlayer({
  chapters,
  position,
  scene,
  model,
  sceneIndex,
}: {
  chapters: Chapter[];
  position?: Position;
  scene: Scene;
  model: string;
  sceneIndex: number;
}) {
  const snapshot = useSyncExternalStore(music.subscribe, music.getSnapshot);
  const bookId = chapters[0]?.bookId;
  const book = useLiveQuery(
    () => (bookId ? db.books.get(bookId) : undefined),
    [bookId],
  );
  const storedPalette = useLiveQuery(
    async () =>
      (await db.settings.get(`palette:${bookId}`))?.value as
        Palette | undefined,
    [bookId],
  );
  const analyses = useLiveQuery(async () => {
    const rows = await db.analyses.bulkGet(
      chapters.map((c) => cacheKey(c.hash, model)),
    );
    return rows
      .filter((r) => r?.source === 'gemini')
      .map((r) => r!.data as Analysis);
  }, [chapters, model]);
  const spine = useMemo(
    () =>
      chapters.map((c) => ({ href: c.href, paragraphs: c.paragraphs.length })),
    [chapters],
  );
  const demand = useMemo(
    () => buildDemand(book ?? { id: bookId ?? '', title: '' }, analyses ?? []),
    [book, bookId, analyses],
  );
  const playback =
    useLiveQuery(
      async () =>
        ((await db.settings.get('playback'))?.value as PlaybackSettings) ??
        playbackDefaults,
    ) ?? playbackDefaults;
  const scheduler =
    useLiveQuery(
      async () =>
        ((await db.settings.get('scheduler'))?.value as SchedulerParams) ??
        defaults,
    ) ?? defaults;
  useEffect(() => {
    void music.restore();
    return () => {
      void music.pause();
    };
  }, []);
  useEffect(() => {
    music.configure(playback, scheduler);
  }, [playback, scheduler]);
  useEffect(() => {
    if (!position || !chapters[position.chapter]) return;
    music.setScene({
      bookId: position.bookId,
      bookTitle: book?.title,
      spine,
      mapParagraph: position.mapParagraph,
      chapter: position.chapter,
      paragraph: position.paragraph,
      chapterWords: chapters[position.chapter].wordCount,
      scene,
      sceneIndex,
      nextScene: analyses?.find(
        (a) => a.chapter_id === chapters[position.chapter].hash,
      )?.scenes[sceneIndex + 1],
      remainingWords: chapters[position.chapter].paragraphs
        .slice(position.paragraph, scene.end_paragraph + 1)
        .reduce((n, p) => n + words(p), 0),
      wpm: position.wpm,
      navigation: position.navigation,
      demand,
      palette: storedPalette,
    });
  }, [
    position,
    chapters,
    spine,
    book?.title,
    scene,
    sceneIndex,
    demand,
    analyses,
    storedPalette,
  ]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden)
        void music.tick().catch(() => music.reportUnavailable());
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  const set = <K extends keyof PlaybackSettings>(
    key: K,
    value: PlaybackSettings[K],
  ) => void repository.setSetting('playback', { ...playback, [key]: value });
  if (snapshot.mapped)
    return (
      <section
        className="music-player album-player"
        aria-label="Музыкальный проигрыватель"
      >
        <h3>Альбом книги</h3>
        <p className="album-scene" data-testid="album-scene">
          <strong data-testid="album-cue">{snapshot.cue || '—'}</strong>
          <span>{snapshot.scene}</span>
        </p>
        <strong data-testid="playing-track">
          {snapshot.track || 'Трек начнётся после включения'}
        </strong>
        <div className="music-actions">
          <button
            type="button"
            className="primary"
            onClick={() =>
              void (snapshot.playing ? music.pause() : music.start())
            }
          >
            {snapshot.playing ? 'Пауза' : 'Включить звук'}
          </button>
          <button
            type="button"
            disabled={!snapshot.playing}
            onClick={() => void music.skipTrack()}
          >
            Следующий трек
          </button>
        </div>
        <label>
          Громкость
          <input
            aria-label="Общая громкость"
            type="range"
            min="0"
            max="1"
            step=".01"
            value={playback.master}
            onChange={(e) => set('master', Number(e.target.value))}
          />
        </label>
        <button
          type="button"
          aria-pressed={snapshot.locked}
          onClick={() => music.toggleLock()}
        >
          {snapshot.locked
            ? 'Разрешить смену музыки'
            : 'Удерживать текущий трек'}
        </button>
        <p role="status" data-testid="music-status">
          {snapshot.status}
        </p>
      </section>
    );
  return (
    <section className="music-player" aria-label="Музыкальный проигрыватель">
      <h3>Звучание книги</h3>
      {!snapshot.library && (
        <p className="hint">
          {snapshot.album
            ? 'Альбом в Настройках › Музыка составлен для другой книги.'
            : 'Добавьте музыку в Настройках › Музыка.'}
        </p>
      )}
      <div className="music-actions">
        <button
          type="button"
          disabled={!snapshot.library}
          onClick={() =>
            void (snapshot.playing ? music.pause() : music.start())
          }
        >
          {snapshot.playing ? 'Пауза' : 'Включить звук'}
        </button>
      </div>
      <button
        type="button"
        disabled={!snapshot.playing}
        onClick={() => void music.resetTrack()}
      >
        Пропустить трек
      </button>
      <button
        type="button"
        aria-pressed={snapshot.locked}
        onClick={() => music.toggleLock()}
      >
        {snapshot.locked ? 'Разрешить смену музыки' : 'Удерживать текущий трек'}
      </button>
      <p role="status" data-testid="music-status">
        {snapshot.status}
      </p>
      {snapshot.track && (
        <>
          <strong data-testid="playing-track">{snapshot.track}</strong>
          <small>{snapshot.attribution}</small>
        </>
      )}
      <p className="hint">Окружение: {musicLabel(snapshot.ambient)}</p>
      <label>
        Громкость
        <input
          aria-label="Общая громкость"
          type="range"
          min="0"
          max="1"
          step=".01"
          value={playback.master}
          onChange={(e) => set('master', Number(e.target.value))}
        />
      </label>
      <details>
        <summary>Музыка и окружение</summary>
        {(['bgm', 'ambient'] as const).map((bus) => (
          <div key={bus}>
            <label>
              {bus === 'bgm' ? 'Музыка' : 'Окружение'}
              <input
                aria-label={
                  bus === 'bgm' ? 'Громкость музыки' : 'Громкость окружения'
                }
                type="range"
                min="0"
                max="1"
                step=".01"
                value={playback[bus]}
                onChange={(e) => set(bus, Number(e.target.value))}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={playback[bus === 'bgm' ? 'muteBgm' : 'muteAmbient']}
                onChange={(e) =>
                  set(
                    bus === 'bgm' ? 'muteBgm' : 'muteAmbient',
                    e.target.checked,
                  )
                }
              />
              Выключить {bus === 'bgm' ? 'музыку' : 'окружение'}
            </label>
          </div>
        ))}
      </details>
    </section>
  );
}
export function BookAnalytics({
  book,
  demand,
  analyses,
  close,
}: {
  book: Book;
  demand: Demand;
  analyses: Analysis[];
  close: () => void;
}) {
  useDialogHistory(true, close);
  const dialog = useRef<HTMLDialogElement>(null);
  const palette = useLiveQuery(
    async () =>
      (await db.settings.get(`palette:${book.id}`))?.value as
        Palette | undefined,
    [book.id],
  );
  const snapshot = useSyncExternalStore(music.subscribe, music.getSnapshot);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function update(next: Palette) {
    await repository.setSetting(`palette:${book.id}`, next);
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(demand, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'demand.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function suggest() {
    if (!palette) return;
    const bindings = { ...palette.leitmotifs };
    for (const entity of demand.leitmotif_candidates
      .filter(
        (e) =>
          e !== demand.leitmotif_candidates.find((x) => x.kind === 'character'),
      )
      .slice(0, 5)) {
      const relevant = analyses
        .flatMap((a) => a.scenes)
        .filter((s) =>
          s.entities.some((e) => entityKey(e) === entityKey(entity)),
        );
      const counts = new Map<string, number>();
      for (const s of relevant) counts.set(s.cue, (counts.get(s.cue) ?? 0) + 1);
      relevant.sort((a, b) => counts.get(b.cue)! - counts.get(a.cue)!);
      const representative = relevant[0];
      if (!representative) continue;
      const track = chooseTrack(
        representative,
        musicLibrary.tracks,
        { ...palette, leitmotifs: {} },
        [],
        0,
        0,
        () => 0,
      );
      if (track) bindings[entityKey(entity)] = track.id;
    }
    await update({ ...palette, leitmotifs: bindings });
    await music.resetTrack();
  }
  return (
    <dialog
      ref={dialog}
      className="analytics-dialog"
      aria-labelledby="analytics-title"
      onCancel={close}
    >
      <div className="dialog-heading">
        <h2 id="analytics-title">Аналитика книги</h2>
        <button type="button" onClick={close} aria-label="Закрыть аналитику">
          ✕
        </button>
      </div>
      <p>
        {demand.chapters} проанализированных глав · {demand.scenes} сцен
      </p>
      <button type="button" disabled={!demand.scenes} onClick={download}>
        Экспорт demand.json
      </button>
      {!demand.chapters && (
        <p className="hint">
          Статистика появится после анализа глав. Включите анализ сцен в
          настройках.
        </p>
      )}
      <div className="histograms" hidden={!demand.chapters}>
        {(['cue', 'intensity', 'setting', 'ambient'] as const).map((kind) => (
          <section key={kind}>
            <h3>
              {
                {
                  cue: 'Музыкальные ситуации',
                  intensity: 'Интенсивность',
                  setting: 'Мир',
                  ambient: 'Окружение',
                }[kind]
              }
            </h3>
            {Object.entries(demand[kind])
              .sort((a, b) => b[1] - a[1])
              .map(([key, value]) => (
                <div className="histogram-row" key={key}>
                  <span>{musicLabel(key)}</span>
                  <meter value={value} min="0" max="1" />
                  <span>{Math.round(value * 100)}%</span>
                </div>
              ))}
          </section>
        ))}
      </div>
      <details>
        <summary>Музыкальные ситуации по мирам</summary>
        {Object.entries(demand.cue_by_setting).map(([setting, cues]) => (
          <section key={setting}>
            <h4>{musicLabel(setting)}</h4>
            {Object.entries(cues).map(([cue, value]) => (
              <p key={cue}>
                {musicLabel(cue)}: {Math.round(value * 100)}%
              </p>
            ))}
          </section>
        ))}
      </details>
      <h3>Палитра книги</h3>
      <p className="hint">
        25–40 треков, если в библиотеке достаточно подходящих записей.
        Сохраняется до явного пересоздания. Недавние треки исключаются;
        совместимые с настроением сцены лейтмотивы могут повторяться.
      </p>
      <button
        type="button"
        disabled={!snapshot.library || !demand.scenes}
        onClick={() =>
          void music
            .rebuild(demand)
            .catch(() => setError('Не удалось сохранить палитру.'))
        }
      >
        {palette ? 'Пересоздать палитру' : 'Создать палитру'}
      </button>
      {palette && (
        <>
          <p>{palette.trackIds.length} треков</p>
          <div className="palette-list">
            {musicLibrary.tracks
              .filter((t) => palette.trackIds.includes(t.id))
              .map((track) => (
                <div className="palette-row" key={track.id}>
                  <span>
                    {track.title}
                    <small>
                      {musicLabel(track.cue)} / {musicLabel(track.setting)} /{' '}
                      {track.intensity}
                    </small>
                  </span>
                  <label>
                    <input
                      type="checkbox"
                      checked={palette.pinned.includes(track.id)}
                      onChange={(e) =>
                        void update({
                          ...palette,
                          pinned: e.target.checked
                            ? [...palette.pinned, track.id]
                            : palette.pinned.filter((id) => id !== track.id),
                        })
                      }
                    />
                    Закрепить
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={palette.banned.includes(track.id)}
                      onChange={(e) =>
                        void update({
                          ...palette,
                          banned: e.target.checked
                            ? [...palette.banned, track.id]
                            : palette.banned.filter((id) => id !== track.id),
                        }).then(() => music.resetTrack())
                      }
                    />
                    Запретить
                  </label>
                </div>
              ))}
          </div>
          <h3>Лейтмотивы</h3>
          <button type="button" onClick={() => void suggest()}>
            Предложить для частых персонажей и мест
          </button>
          {demand.leitmotif_candidates.slice(0, 30).map((entity) => (
            <label className="motif-row" key={entityKey(entity)}>
              {entity.name} (
              {entity.kind === 'character' ? 'персонаж' : 'место'}, глав:{' '}
              {entity.chapters})
              <select
                aria-label={`Лейтмотив: ${entity.name}`}
                value={palette.leitmotifs[entityKey(entity)] ?? ''}
                onChange={(e) =>
                  void update({
                    ...palette,
                    leitmotifs: {
                      ...palette.leitmotifs,
                      [entityKey(entity)]: e.target.value,
                    },
                  }).then(() => music.resetTrack())
                }
              >
                <option value="">Без привязки</option>
                {musicLibrary.tracks
                  .filter((t) => !t.vocals && !palette.banned.includes(t.id))
                  .map((t) => (
                    <option value={t.id} key={t.id}>
                      {t.title}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </>
      )}
      {!palette && (
        <p>Создайте палитру, чтобы закрепить треки и назначить лейтмотивы.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
