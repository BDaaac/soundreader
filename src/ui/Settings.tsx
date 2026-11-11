import { useEffect, useRef, useState } from 'react';
import {
  defaultAnalysisSettings,
  readAnalysisSettings,
  type AnalysisSettings,
} from '../analysis/queue';
import { repository } from '../storage/repository';
import {
  defaults,
  schedulerSchema,
  type SchedulerParams,
} from '../audio/scheduler';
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
export function Settings({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState<AnalysisSettings>(defaultAnalysisSettings);
  const [ready, setReady] = useState(false);
  const [consentRecorded, setConsentRecorded] = useState(false);
  const [error, setError] = useState('');
  const [scheduler, setScheduler] = useState<SchedulerParams>(defaults);
  useEffect(() => {
    dialog.current?.showModal();
    void readAnalysisSettings().then((v) => {
      setValue(v);
      setConsentRecorded(v.consent);
      setReady(true);
    });
    void repository.setting('scheduler', defaults).then(setScheduler);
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
        <fieldset disabled={!ready}>
          <legend>Анализ сцен</legend>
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
          <label className="check">
            <input
              type="checkbox"
              checked={value.enabled}
              onChange={(e) => field('enabled', e.target.checked)}
            />
            Анализировать главы в фоне
          </label>
          {!consentRecorded && (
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
          )}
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
        <fieldset>
          <legend>Будущие музыкальные переходы</legend>
          <p className="hint">
            Правила уже рассчитываются во время чтения. Воспроизведение музыки
            пока не подключено.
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
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={!ready} type="submit">
          Сохранить настройки
        </button>
      </form>
    </dialog>
  );
}
