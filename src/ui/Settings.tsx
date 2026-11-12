import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowLeft,
  X,
  ChevronRight,
  BookOpen,
  Palette,
  Sparkles,
  Music2,
  HardDrive,
  User,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useDialogHistory } from './dialogHistory';
import { MusicImport } from './MusicImport';
import { AlbumImport } from './AlbumImport';
import { BackupSettings } from './BackupSettings';
import type { Book } from '../core/model';
import type { ReadingPreferences } from './preferences';
import { ReadingSettings } from './ReadingSettings';
import { AnalysisStatus, StorageSettings } from './SettingsExtras';
import { music } from '../music/controller';
import { musicLibrary } from '../music/library';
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
const sections = [
  ['reading', 'Чтение', 'Шрифт, страницы и экран', BookOpen],
  ['appearance', 'Внешний вид', 'Цветовая схема', Palette],
  ['analysis', 'Анализ сцен', 'Gemini, импорт и состояние анализа', Sparkles],
  ['music', 'Музыка', 'Библиотека, громкость и переходы', Music2],
  ['storage', 'Хранилище', 'Резервная копия и кэш', HardDrive],
  ['account', 'Аккаунт', 'Данные на этом устройстве', User],
] as const;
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
const models = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
export function Settings({
  close,
  book,
  prefs,
  change,
  initialSection = '',
}: {
  close: () => void;
  book?: Book;
  prefs: ReadingPreferences;
  change: (p: ReadingPreferences) => void;
  initialSection?: string;
}) {
  const [section, setSection] = useState(initialSection);
  const back = () => (section ? setSection('') : close());
  useDialogHistory(true, back);
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(defaultAnalysisSettings);
  const committed = useRef(defaultAnalysisSettings);
  const [scheduler, setScheduler] = useState(defaults);
  const [playback, setPlayback] = useState(playbackDefaults);
  const [ready, setReady] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState('');
  const [showKey, setShowKey] = useState(false);
  const sound = useSyncExternalStore(music.subscribe, music.getSnapshot);
  useEffect(() => {
    dialog.current?.showModal();
    void Promise.all([
      repository.setting('analysis', defaultAnalysisSettings),
      repository.setting('scheduler', defaults),
      repository.setting('playback', playbackDefaults),
    ]).then(([a, s, p]) => {
      committed.current = { ...defaultAnalysisSettings, ...a };
      setValue(committed.current);
      setScheduler(s);
      setPlayback(p);
      setReady(true);
    });
  }, []);
  const error = (key: string, message = '') =>
    setErrors((old) => ({ ...old, [key]: message }));
  const persist = (key: string, next: unknown) => {
    setSaved('');
    void repository
      .setSetting(key, next)
      .then(() => setSaved('Изменения сохранены'))
      .catch(() =>
        error(key, 'Не удалось сохранить. Проверьте свободное место.'),
      );
  };
  const field = <K extends keyof AnalysisSettings>(
    key: K,
    v: AnalysisSettings[K],
  ) => {
    const next = { ...value, [key]: v };
    if (key === 'consent' && !v) next.enabled = false;
    if (key === 'enabled' && v && !next.consent) {
      error(key, 'Сначала разрешите отправку текста.');
      return;
    }
    setValue(next);
    if (
      (key === 'model' || key === 'bulkModel') &&
      !(key === 'bulkModel' && v === '') &&
      !/^[a-zA-Z0-9._-]+$/.test(String(v))
    ) {
      error(key, 'Введите имя модели латиницей, без пробелов.');
      return;
    }
    if (typeof v === 'number' && (!Number.isFinite(v) || v <= 0)) {
      error(key, 'Введите положительное число.');
      return;
    }
    const valid = { ...committed.current, [key]: v };
    if (key === 'consent' && !v) valid.enabled = false;
    committed.current = valid;
    error(key);
    persist('analysis', valid);
  };
  const audio = (next: PlaybackSettings) => {
    setPlayback(next);
    const checked = playbackSchema.safeParse(next);
    if (!checked.success) {
      error('playback', checked.error.issues[0].message);
      return;
    }
    error('playback');
    persist('playback', checked.data);
    music.configure(checked.data, scheduler);
  };
  const schedule = (next: SchedulerParams) => {
    setScheduler(next);
    const checked = schedulerSchema.safeParse(next);
    if (!checked.success) {
      error('scheduler', checked.error.issues[0].message);
      return;
    }
    error('scheduler');
    persist('scheduler', checked.data);
    music.configure(playback, checked.data);
  };
  const modelField = (key: 'model' | 'bulkModel', label: string) => (
    <label>
      {label}
      <select
        aria-label={label}
        value={models.includes(value[key] ?? '') ? value[key] : 'custom'}
        onChange={(e) => {
          if (e.target.value === 'custom') field(key, '');
          else field(key, e.target.value);
        }}
      >
        {models.map((m) => (
          <option key={m}>{m}</option>
        ))}
        <option value="custom">Другая модель…</option>
      </select>
      {!models.includes(value[key] ?? '') && (
        <input
          aria-label={`${label}: имя`}
          value={value[key] ?? ''}
          onChange={(e) => field(key, e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      )}
      {errors[key] && <small role="alert">{errors[key]}</small>}
    </label>
  );
  return (
    <dialog
      ref={dialog}
      className="settings-dialog"
      aria-labelledby="settings-title"
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
    >
      <div className="settings-shell">
        <header className="dialog-heading">
          {section && (
            <button
              className="icon-button"
              aria-label="Назад к настройкам"
              onClick={back}
            >
              <ArrowLeft aria-hidden="true" />
            </button>
          )}
          <h2 id="settings-title">
            {sections.find((s) => s[0] === section)?.[1] ?? 'Настройки'}
          </h2>
          <button
            className="icon-button"
            aria-label="Закрыть настройки"
            onClick={close}
          >
            <X aria-hidden="true" />
          </button>
        </header>
        {!section && (
          <nav className="settings-root" aria-label="Разделы настроек">
            {sections.map(([id, title, summary, Icon]) => (
              <button
                className="settings-row"
                key={id}
                onClick={() => {
                  setSection(id);
                  dialog.current?.scrollTo(0, 0);
                }}
              >
                <Icon aria-hidden="true" />
                <span>
                  <strong>{title}</strong>
                  <small>{summary}</small>
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
            ))}
          </nav>
        )}
        {(section === 'reading' || section === 'appearance') && (
          <section id="settings-reading">
            <p className="hint">Применяется сразу ко всем книгам.</p>
            <ReadingSettings
              value={prefs}
              change={change}
              status=""
              themesOnly={section === 'appearance'}
            />
          </section>
        )}
        {section === 'analysis' && (
          <fieldset disabled={!ready} id="settings-analysis">
            <AnalysisStatus
              book={book}
              onImported={() => {
                void repository
                  .setting('analysis', defaultAnalysisSettings)
                  .then((v) => {
                    committed.current = v;
                    setValue(v);
                  });
              }}
            >
              <h3>Ключ и модель</h3>
              <label>
                API-ключ Gemini
                <input
                  aria-label="API-ключ Gemini"
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={value.apiKey}
                  onChange={(e) => field('apiKey', e.target.value.trim())}
                />
              </label>
              <button className="quiet" onClick={() => setShowKey(!showKey)}>
                {showKey ? (
                  <EyeOff aria-hidden="true" />
                ) : (
                  <Eye aria-hidden="true" />
                )}
                {showKey ? 'Скрыть ключ' : 'Показать ключ'}
              </button>
              <p className="hint">Ключ хранится только в этом браузере.</p>
              {modelField('model', 'Модель')}
              {modelField('bulkModel', 'Модель для пакетного анализа')}
              <p className="hint">
                Для анализа текст глав отправляется Google. На бесплатном тарифе
                он может использоваться для улучшения продуктов.
              </p>
              <label className="switch-row">
                <span>Понимаю и разрешаю отправку текста</span>
                <input
                  type="checkbox"
                  checked={value.consent}
                  onChange={(e) => field('consent', e.target.checked)}
                />
              </label>
              <label className="switch-row">
                <span>Анализировать главы в фоне</span>
                <input
                  type="checkbox"
                  checked={value.enabled}
                  onChange={(e) => field('enabled', e.target.checked)}
                />
              </label>
              {errors.enabled && <p role="alert">{errors.enabled}</p>}
            </AnalysisStatus>
            <details>
              <summary>Лимиты проекта Google</summary>
              <p className="hint">
                Сверьте значения с AI Studio: это настройки приложения, а не
                гарантия квоты.
              </p>
              {(
                [
                  ['batchTokens', 'Бюджет токенов на пакет', 10000, 250000],
                  ['rpm', 'Запросов в минуту', 1, 1000],
                  ['tpm', 'Токенов в минуту', 1, 1000000],
                  ['rpd', 'Запросов за 24 часа', 1, 10000],
                ] as const
              ).map(([key, label, min, max]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min={min}
                    max={max}
                    value={value[key] ?? 100000}
                    onChange={(e) => field(key, Number(e.target.value))}
                  />
                  {errors[key] && <small role="alert">{errors[key]}</small>}
                </label>
              ))}
            </details>
          </fieldset>
        )}
        {section === 'music' && (
          <section id="settings-music">
            <label className="switch-row">
              <span>Включить музыку</span>
              <input
                type="checkbox"
                checked={sound.playing}
                disabled={!sound.library && !sound.album}
                onChange={() =>
                  void (sound.playing ? music.pause() : music.start())
                }
              />
            </label>
            {!sound.library && !sound.album && (
              <p className="hint">Сначала добавьте альбом или библиотеку.</p>
            )}
            <AlbumImport />
            <h3>Библиотека для подбора по анализу</h3>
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
                  onChange={(e) =>
                    audio({ ...playback, [bus]: Number(e.target.value) })
                  }
                />
              </label>
            ))}
            <details>
              <summary>Музыкальные переходы</summary>
              <div className="settings-grid">
                {(
                  [
                    [
                      'noRepeatChapters',
                      'Не повторять в последних главах',
                      0,
                      50,
                    ],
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
                      type="number"
                      step="any"
                      min={min}
                      max={max}
                      value={playback[key]}
                      onChange={(e) =>
                        audio({ ...playback, [key]: Number(e.target.value) })
                      }
                    />
                  </label>
                ))}
              </div>
              {errors.playback && <p role="alert">{errors.playback}</p>}
              <details>
                <summary>Параметры планировщика</summary>
                <div className="settings-grid">
                  {(Object.keys(defaults) as (keyof SchedulerParams)[]).map(
                    (key) => (
                      <label key={key}>
                        {schedulerLabels[key]}
                        <input
                          type="number"
                          step="any"
                          value={scheduler[key]}
                          onChange={(e) =>
                            schedule({
                              ...scheduler,
                              [key]: Number(e.target.value),
                            })
                          }
                        />
                      </label>
                    ),
                  )}
                </div>
                {errors.scheduler && <p role="alert">{errors.scheduler}</p>}
                <button onClick={() => schedule(defaults)}>
                  Вернуть значения по умолчанию
                </button>
              </details>
            </details>
            <button
              className="danger quiet"
              onClick={() => {
                if (
                  confirm('Удалить импортированную музыку с этого устройства?')
                )
                  void music
                    .clear()
                    .catch(() => error('music', 'Не удалось очистить музыку.'));
              }}
            >
              Очистить музыкальную библиотеку
            </button>
          </section>
        )}
        {section === 'storage' && (
          <section id="settings-storage">
            <StorageSettings />
            <BackupSettings />
          </section>
        )}
        {section === 'account' && (
          <section id="settings-account">
            <p>Сейчас библиотека хранится на этом устройстве.</p>
          </section>
        )}
        {saved && section && (
          <p className="autosave-status" role="status">
            {saved}
          </p>
        )}
      </div>
    </dialog>
  );
}
