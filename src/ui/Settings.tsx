import { useDialogHistory } from './dialogHistory';
import { MusicImport } from './MusicImport';
import { BackupSettings } from './BackupSettings';
import type { Book } from '../core/model';
import type { ReadingPreferences } from './preferences';
import { ReadingSettings } from './ReadingSettings';
import { AnalysisStatus } from './SettingsExtras';
import { StorageSettings } from './SettingsExtras';
import { music } from '../music/controller';
import { musicLibrary } from '../music/library';
import { useSyncExternalStore } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  defaultAnalysisSettings,
  type AnalysisSettings,
} from '../analysis/queue';
import { repository } from '../storage/repository';
import {
  defaults,
  schedulerSchema,
  type SchedulerParams,
} from '../audio/scheduler';
import {
  playbackDefaults,
  playbackSchema,
  type PlaybackSettings,
} from '../music/engine';
const schedulerLabels: Record<keyof SchedulerParams, string> = {
  alpha: 'Сглаживание EMA',
  valenceWeight: 'Вес эмоционального знака',
  arousalWeight: 'Вес активности',
  tensionWeight: 'Вес напряжения',
  high: 'Верхний порог смены',
  low: 'Нижний порог удержания',
  minDwell: 'Минимальная длительность, с',
  dramaticDwell: 'Пауза резкого перехода, с',
  tensionJump: 'Скачок напряжения',
  confirmParagraphs: 'Абзацев для подтверждения',
  confirmSeconds: 'Секунд для подтверждения',
  skimScenes: 'Сцен при быстром просмотре',
  skimWindow: 'Окно быстрого просмотра, с',
  stableSeconds: 'Пауза стабилизации, с',
  initialWpm: 'Начальный темп, слов/мин',
  wpmAlpha: 'Сглаживание темпа',
  idleFactor: 'Множитель простоя',
  skimFactor: 'Множитель быстрого чтения',
  lookAhead: 'Подготовка следующей сцены, с',
  chapterLookAhead: 'Подготовка следующей главы, с',
  naturalEnding: 'Ожидание конца трека, с',
  crossfadeSeconds: 'Плавный переход, с',
};
export function Settings({
  close,
  book,
  prefs,
  change,
}: {
  close: () => void;
  book?: Book;
  prefs: ReadingPreferences;
  change: (p: ReadingPreferences) => void;
}) {
  useDialogHistory(true, close);
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState<AnalysisSettings>(defaultAnalysisSettings);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [scheduler, setScheduler] = useState<SchedulerParams>(defaults);
  const [playback, setPlayback] = useState<PlaybackSettings>(playbackDefaults);
  const sound = useSyncExternalStore(music.subscribe, music.getSnapshot);
  useEffect(() => {
    dialog.current?.showModal();
    void repository
      .setting('analysis', defaultAnalysisSettings)
      .then((saved) => {
        const v = { ...defaultAnalysisSettings, ...saved };
        setValue(v);
        setReady(true);
      });
    void repository.setting('scheduler', defaults).then(setScheduler);
    void repository.setting('playback', playbackDefaults).then(setPlayback);
  }, []);
  const field = <K extends keyof AnalysisSettings>(
    key: K,
    v: AnalysisSettings[K],
  ) => setValue((old) => ({ ...old, [key]: v }));
  return (
    <dialog
      ref={dialog}
      className="settings-dialog"
      aria-labelledby="settings-title"
      onCancel={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (value.enabled && !value.consent) {
            setError(
              'Подтвердите условия передачи текста перед включением анализа.',
            );
            return;
          }
          try {
            const checked = schedulerSchema.safeParse(scheduler);
            if (!checked.success) {
              setError(checked.error.issues[0].message);
              return;
            }
            const audio = playbackSchema.safeParse(playback);
            if (!audio.success) {
              setError('Проверьте диапазоны музыкальных настроек.');
              return;
            }
            await repository.setSetting('playback', audio.data);
            await repository.setSetting('scheduler', checked.data);
            await repository.setSetting('analysis', value);
            close();
          } catch {
            setError('Не удалось сохранить настройки.');
          }
        }}
      >
        <div className="dialog-heading">
          <h2 id="settings-title">Настройки</h2>
          <button type="button" onClick={close} aria-label="Закрыть настройки">
            ✕
          </button>
        </div>
        <nav className="settings-nav" aria-label="Разделы настроек">
          <a href="#settings-reading">Чтение</a>
          <a href="#settings-appearance">Внешний вид</a>
          <a href="#settings-analysis">Анализ сцен</a>
          <a href="#settings-music">Музыка</a>
          <a href="#settings-storage">Хранилище</a>
        </nav>
        <section id="settings-reading">
          <h3>Чтение (по умолчанию)</h3>
          <p className="hint">Применяется сразу ко всем книгам.</p>
          <div id="settings-appearance">
            <h3>Внешний вид</h3>
            <ReadingSettings value={prefs} change={change} status="" />
          </div>
        </section>
        <fieldset disabled={!ready} id="settings-analysis">
          <legend>Анализ сцен (Gemini)</legend>
          <AnalysisStatus
            book={book}
            onImported={() => {
              void repository
                .setting('analysis', defaultAnalysisSettings)
                .then(setValue);
            }}
          />
          <label>
            API-ключ Gemini
            <input
              aria-label="API-ключ Gemini"
              type="password"
              autoComplete="off"
              value={value.apiKey}
              onChange={(e) => field('apiKey', e.target.value.trim())}
            />
          </label>
          <p className="hint">
            Ключ хранится в этом браузере. Не используйте его на общем
            устройстве.
          </p>
          <label>
            Модель
            <input
              required
              pattern="[a-zA-Z0-9._-]+"
              value={value.model}
              onChange={(e) => field('model', e.target.value)}
            />
          </label>
          <label>
            Модель для пакетного анализа
            <input
              list="bulk-models"
              pattern="[a-zA-Z0-9._-]+"
              value={value.bulkModel ?? ''}
              placeholder="Та же модель"
              onChange={(e) => field('bulkModel', e.target.value)}
            />
            <datalist id="bulk-models">
              <option value="gemini-3.5-flash-lite" />
              <option value="gemini-3.1-flash-lite" />
            </datalist>
          </label>
          <p className="hint">
            Пакеты последовательных разделов от места чтения. Проверьте квоты
            выбранной модели в{' '}
            <a
              href="https://aistudio.google.com/rate-limit"
              target="_blank"
              rel="noreferrer"
            >
              AI Studio
            </a>
            ; публичной гарантии RPD нет.
          </p>
          <label>
            Бюджет токенов на пакет
            <input
              type="number"
              min="10000"
              max="250000"
              required
              value={value.batchTokens ?? 100000}
              onChange={(e) => field('batchTokens', Number(e.target.value))}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={value.enabled}
              onChange={(e) => field('enabled', e.target.checked)}
            />
            Анализировать главы в фоне
          </label>
          {
            <div className="privacy">
              <p>
                Для анализа текст глав отправляется Google. На бесплатном тарифе
                Google может использовать переданные данные для улучшения
                продуктов. Сам файл книги остаётся на устройстве.
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={value.consent}
                  onChange={(e) => field('consent', e.target.checked)}
                />
                Понимаю и разрешаю отправку текста
              </label>
            </div>
          }
          <details>
            <summary>Лимиты проекта Google</summary>
            <p className="hint">
              Сверьте значения с AI Studio. Это консервативные настройки
              приложения, а не гарантия квоты Google.
            </p>
            <div className="settings-grid">
              {(
                [
                  ['rpm', 'Запросов в минуту', 1000],
                  ['tpm', 'Токенов в минуту', 1000000],
                  ['rpd', 'Запросов за 24 часа', 10000],
                ] as const
              ).map(([key, label, max]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    required
                    min="1"
                    max={max}
                    value={value[key]}
                    onChange={(e) => field(key, Number(e.target.value))}
                  />
                </label>
              ))}
            </div>
          </details>
        </fieldset>
        <fieldset id="settings-transitions">
          <legend>Музыкальные переходы</legend>
          <p className="hint">
            Бой и резкий скачок переключают музыку сразу. Спокойные изменения
            ждут границы главы; в длинных главах работают пороги ниже.
          </p>
          <details>
            <summary>Параметры планировщика</summary>
            <div className="settings-grid">
              {(Object.keys(defaults) as (keyof SchedulerParams)[]).map(
                (key) => (
                  <label key={key}>
                    {schedulerLabels[key]}
                    <input
                      type="number"
                      required
                      step="any"
                      value={scheduler[key]}
                      onChange={(e) =>
                        setScheduler((s) => ({
                          ...s,
                          [key]: Number(e.target.value),
                        }))
                      }
                    />
                  </label>
                ),
              )}
            </div>
            <button type="button" onClick={() => setScheduler(defaults)}>
              Вернуть значения по умолчанию
            </button>
          </details>
        </fieldset>
        <fieldset id="settings-music">
          <legend>Музыка</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={sound.playing}
              disabled={!sound.library}
              onChange={() =>
                void (sound.playing ? music.pause() : music.start())
              }
            />
            Включить музыку
          </label>
          <MusicImport />
          <p role="status">
            Треки: {musicLibrary.tracks.length} · Фон:{' '}
            {musicLibrary.ambient.length}
          </p>
          {(['bgm', 'ambient'] as const).map((bus) => (
            <label key={bus}>
              {bus === 'bgm' ? 'Громкость музыки' : 'Громкость окружения'}
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={playback[bus]}
                onChange={(e) => {
                  const next = { ...playback, [bus]: Number(e.target.value) };
                  setPlayback(next);
                  music.configure(next, scheduler);
                  void repository.setSetting('playback', next);
                }}
              />
            </label>
          ))}
          <button
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  'Удалить импортированную музыку с этого устройства?',
                )
              )
                void music
                  .clear()
                  .catch(() => setError('Не удалось очистить музыку.'));
            }}
          >
            Очистить музыкальную библиотеку
          </button>
          <div className="settings-grid">
            {(
              [
                ['noRepeatChapters', 'Не повторять в последних главах', 0, 50],
                ['ambientDb', 'Окружение относительно музыки, дБ', -60, 0],
                ['ambientFade', 'Переход окружения, с', 0.5, 30],
                ['calmFade', 'Спокойный переход, с', 0.5, 15],
                ['urgentFade', 'Боевой переход, с', 0.1, 5],
                ['longChapterWords', 'Длинная глава, слов', 500, 50000],
              ] as const
            ).map(([key, label, min, max]) => (
              <label key={key}>
                {label}
                <input
                  required
                  type="number"
                  step="any"
                  min={min}
                  max={max}
                  value={playback[key]}
                  onChange={(e) =>
                    setPlayback((p) => ({
                      ...p,
                      [key]: Number(e.target.value),
                    }))
                  }
                />
              </label>
            ))}
          </div>
        </fieldset>
        <section id="settings-storage">
          <h3>Хранилище</h3>
          <StorageSettings />
          <BackupSettings />
        </section>
        <section id="settings-account">
          <h3>Аккаунт и синхронизация</h3>
          <p className="hint">Сейчас библиотека хранится на этом устройстве.</p>
        </section>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={!ready} type="submit">
          Сохранить настройки
        </button>
      </form>
    </dialog>
  );
}
