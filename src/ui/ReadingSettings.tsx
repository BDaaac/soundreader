import { useEffect, useState } from 'react';
import {
  readingDefaults,
  themeNames,
  type ReadingPreferences,
} from './preferences';
export function useWakeLock(enabled: boolean) {
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (!enabled) return;
    let lock: WakeLockSentinel | undefined;
    let disposed = false;
    async function acquire() {
      if (document.hidden || disposed) return;
      if (!('wakeLock' in navigator)) {
        setStatus('Браузер не поддерживает удержание экрана.');
        return;
      }
      try {
        const acquired = await navigator.wakeLock.request('screen');
        if (disposed) {
          void acquired.release();
          return;
        }
        lock = acquired;
        setStatus('Экран остаётся включённым.');
      } catch {
        setStatus(
          'Не удалось удержать экран. Проверьте режим энергосбережения.',
        );
      }
    }
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      disposed = true;
      void lock?.release();
      document.removeEventListener('visibilitychange', acquire);
    };
  }, [enabled]);
  return enabled ? status : '';
}
export function ReadingSettings({
  value,
  change,
  status,
  themesOnly = false,
}: {
  value: ReadingPreferences;
  change: (v: ReadingPreferences) => void;
  status: string;
  themesOnly?: boolean;
}) {
  return (
    <div className="reading-settings">
      {!themesOnly && (
        <fieldset className="setting-card">
          <legend>Листать страницы</legend>
          <div className="segmented">
            {(
              [
                ['pages', 'Горизонтально'],
                ['scroll', 'Вертикально'],
              ] as const
            ).map(([mode, label]) => (
              <button
                type="button"
                key={mode}
                aria-pressed={value.mode === mode}
                onClick={() => change({ ...value, mode })}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset className="setting-card theme-options">
        <legend>Цветовая схема</legend>
        {Object.entries(themeNames).map(([key, name]) => (
          <button
            type="button"
            key={key}
            className={`swatch theme-${key}`}
            aria-pressed={value.theme === key}
            onClick={() =>
              change({ ...value, theme: key as ReadingPreferences['theme'] })
            }
          >
            <span aria-hidden="true">Аа</span>
            {name}
          </button>
        ))}
      </fieldset>
      {!themesOnly && (
        <>
          <fieldset className="setting-card">
            <legend>Шрифт</legend>
            <div className="font-options">
              {(['PT Serif', 'Literata', 'Golos Text'] as const).map(
                (family) => (
                  <button
                    type="button"
                    key={family}
                    style={{ fontFamily: family }}
                    aria-pressed={value.family === family}
                    onClick={() => change({ ...value, family })}
                  >
                    {family}
                  </button>
                ),
              )}
            </div>
          </fieldset>
          {(
            [
              ['font', 'Размер шрифта', 9, 40, 1],
              ['lineHeight', 'Межстрочный интервал', 1, 2, 0.05],
              ['margin', 'Поля', 0, 48, 2],
            ] as const
          ).map(([key, label, min, max, step]) => (
            <fieldset className={`setting-card setting-${key}`} key={key}>
              <legend>{label}</legend>
              <div className="reading-stepper">
                <button
                  type="button"
                  aria-label={`Уменьшить: ${label}`}
                  disabled={value[key] <= min}
                  onClick={() =>
                    change({
                      ...value,
                      [key]: Math.max(
                        min,
                        Number((value[key] - step).toFixed(2)),
                      ),
                    })
                  }
                >
                  −
                </button>
                <output aria-label={label}>
                  {key === 'lineHeight'
                    ? `${Math.round(value[key] * 100)}%`
                    : value[key]}
                </output>
                <button
                  type="button"
                  aria-label={`Увеличить: ${label}`}
                  disabled={value[key] >= max}
                  onClick={() =>
                    change({
                      ...value,
                      [key]: Math.min(
                        max,
                        Number((value[key] + step).toFixed(2)),
                      ),
                    })
                  }
                >
                  +
                </button>
              </div>
              {key === 'lineHeight' && (
                <div
                  className="segmented line-height-presets"
                  role="group"
                  aria-label="Быстрый выбор интервала"
                >
                  {(
                    [
                      [1.2, '120%'],
                      [1.35, '135%'],
                      [1.5, '150%'],
                    ] as const
                  ).map(([preset, text]) => (
                    <button
                      type="button"
                      key={preset}
                      aria-pressed={Math.abs(value.lineHeight - preset) < 0.03}
                      onClick={() => change({ ...value, lineHeight: preset })}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              )}
            </fieldset>
          ))}
          <label className="setting-card">
            Толщина шрифта
            <input
              aria-label="Толщина шрифта"
              type="range"
              min="400"
              max="700"
              step="100"
              value={value.weight}
              onChange={(e) =>
                change({ ...value, weight: Number(e.target.value) })
              }
            />
            <span className="weight-caption">
              Тоньше <span>Толще</span>
            </span>
          </label>
          <fieldset className="setting-card">
            <legend>Выравнивание</legend>
            <div className="segmented">
              {(
                [
                  ['left', 'По левому краю'],
                  ['justify', 'По ширине'],
                ] as const
              ).map(([align, label]) => (
                <button
                  type="button"
                  key={align}
                  aria-pressed={value.align === align}
                  onClick={() => change({ ...value, align })}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="switch-row">
              <span>Переносы слов</span>
              <input
                type="checkbox"
                checked={value.hyphenate}
                onChange={(e) =>
                  change({ ...value, hyphenate: e.target.checked })
                }
              />
            </label>
          </fieldset>
          <label className="switch-row setting-card">
            <span>Две страницы в альбомной ориентации</span>
            <input
              type="checkbox"
              checked={value.spread ?? false}
              onChange={(e) => change({ ...value, spread: e.target.checked })}
            />
          </label>
          <label className="switch-row setting-card">
            <span>Поля страницы</span>
            <input
              type="checkbox"
              checked={value.margin > 0}
              onChange={(e) =>
                change({ ...value, margin: e.target.checked ? 16 : 0 })
              }
            />
          </label>
          <label className="switch-row setting-card">
            <span>Не выключать экран</span>
            <input
              type="checkbox"
              checked={value.wake}
              onChange={(e) => change({ ...value, wake: e.target.checked })}
            />
          </label>
          <label className="switch-row setting-card">
            <span>Листать кнопками громкости</span>
            <input
              type="checkbox"
              checked={value.volumeKeys ?? true}
              onChange={(e) =>
                change({ ...value, volumeKeys: e.target.checked })
              }
            />
          </label>
          <label className="switch-row setting-card">
            <span>Инвертировать</span>
            <input
              type="checkbox"
              disabled={value.volumeKeys === false}
              checked={value.invertVolumeKeys ?? false}
              onChange={(e) =>
                change({ ...value, invertVolumeKeys: e.target.checked })
              }
            />
          </label>
          {status && (
            <p role="status" className="hint">
              {status}
            </p>
          )}
          <button
            type="button"
            className="quiet"
            onClick={() => change({ ...readingDefaults, theme: value.theme })}
          >
            Сбросить оформление
          </button>
        </>
      )}
    </div>
  );
}
