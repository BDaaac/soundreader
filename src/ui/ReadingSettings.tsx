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
}: {
  value: ReadingPreferences;
  change: (v: ReadingPreferences) => void;
  status: string;
}) {
  return (
    <div className="reading-settings">
      <label>
        Режим чтения
        <select
          value={value.mode}
          onChange={(e) =>
            change({
              ...value,
              mode: e.target.value as ReadingPreferences['mode'],
            })
          }
        >
          <option value="pages">Листание</option>
          <option value="scroll">Прокрутка</option>
        </select>
      </label>
      <fieldset className="theme-options">
        <legend>Тема</legend>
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
      <label>
        Шрифт
        <select
          value={value.family}
          onChange={(e) =>
            change({
              ...value,
              family: e.target.value as ReadingPreferences['family'],
            })
          }
        >
          {['PT Serif', 'Literata', 'Golos Text'].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      {(
        [
          ['font', 'Размер шрифта', 14, 34, 1],
          ['weight', 'Толщина шрифта', 400, 700, 100],
          ['lineHeight', 'Межстрочный интервал', 1.4, 2, 0.1],
          ['margin', 'Поля', 0, 48, 4],
        ] as const
      ).map(([key, label, min, max, step]) => (
        <label key={key}>
          <span className="setting-caption">
            {label}
            <output>{value[key]}</output>
          </span>
          {key !== 'weight' && (
            <button
              type="button"
              aria-label={`Уменьшить: ${label}`}
              disabled={value[key] <= min}
              onClick={() =>
                change({
                  ...value,
                  [key]: Math.max(min, Number((value[key] - step).toFixed(1))),
                })
              }
            >
              −
            </button>
          )}
          <input
            aria-label={label}
            type="range"
            min={min}
            max={max}
            step={step}
            value={value[key]}
            onChange={(e) =>
              change({ ...value, [key]: Number(e.target.value) })
            }
          />
          {key !== 'weight' && (
            <button
              type="button"
              aria-label={`Увеличить: ${label}`}
              disabled={value[key] >= max}
              onClick={() =>
                change({
                  ...value,
                  [key]: Math.min(max, Number((value[key] + step).toFixed(1))),
                })
              }
            >
              +
            </button>
          )}
        </label>
      ))}
      <label>
        Выравнивание
        <select
          value={value.align}
          onChange={(e) =>
            change({
              ...value,
              align: e.target.value as ReadingPreferences['align'],
            })
          }
        >
          <option value="left">По левому краю</option>
          <option value="justify">По ширине</option>
        </select>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={value.hyphenate}
          onChange={(e) => change({ ...value, hyphenate: e.target.checked })}
        />
        Переносы слов
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={value.wake}
          onChange={(e) => change({ ...value, wake: e.target.checked })}
        />
        Не выключать экран
      </label>
      {status && (
        <p role="status" className="hint">
          {status}
        </p>
      )}
      <button
        type="button"
        onClick={() => change({ ...readingDefaults, theme: value.theme })}
      >
        Сбросить оформление
      </button>
    </div>
  );
}
