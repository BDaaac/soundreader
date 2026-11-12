import { useState } from 'react';
import { exportBackup, restoreBackup } from '../storage/backup';
export function BackupSettings() {
  const [key, setKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  return (
    <section>
      <h3>Резервная копия</h3>
      <p className="hint">
        Метаданные, текст TXT, места чтения, цитаты, закладки, коллекции,
        анализы и настройки в одном JSON. Исходные книги и музыка не включаются:
        сохраните их отдельно и добавьте заново на новом устройстве. TXT можно
        читать из сохранённого текста. Текст остальных форматов
        восстанавливается при повторном импорте книги. Максимум копии — 100 МБ,
        одинаково для экспорта и восстановления.
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={key}
          onChange={(e) => setKey(e.target.checked)}
        />
        Включить API-ключ Gemini в копию
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void exportBackup(key)
            .then((json) => {
              const size = new Blob([json]).size;
              if (
                !window.confirm(
                  `Сохранить резервную копию (${(size / 1024 / 1024).toFixed(1)} МБ)? Исходные файлы книг, кроме текста TXT, нужно сохранить отдельно.`,
                )
              )
                return;
              const url = URL.createObjectURL(
                new Blob([json], { type: 'application/json' }),
              );
              const link = document.createElement('a');
              link.href = url;
              link.download = `soundreader-${new Date().toISOString().slice(0, 10)}.json`;
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
              setStatus('Резервная копия создана.');
            })
            .catch((e) =>
              setStatus(
                e instanceof Error ? e.message : 'Не удалось создать копию.',
              ),
            )
            .finally(() => setBusy(false));
        }}
      >
        Экспорт резервной копии
      </button>
      <label className="file-button">
        Восстановить из JSON
        <input
          aria-label="Восстановить резервную копию"
          type="file"
          accept=".json"
          disabled={busy}
          onChange={async (e) => {
            const input = e.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            if (
              !window.confirm(
                'Объединить копию с библиотекой? Записи с одинаковыми идентификаторами будут заменены. Облачный анализ будет выключен.',
              )
            ) {
              input.value = '';
              return;
            }
            setBusy(true);
            try {
              if (file.size > 100_000_000)
                throw new Error('Копия больше 100 МБ.');
              const count = await restoreBackup(JSON.parse(await file.text()));
              setStatus(
                `Восстановлено книг: ${count}. Перезагрузите приложение, чтобы применить все настройки.`,
              );
            } catch (err) {
              setStatus(
                err instanceof Error
                  ? err.message
                  : 'Не удалось восстановить копию.',
              );
            } finally {
              input.value = '';
              setBusy(false);
            }
          }}
        />
      </label>
      {status && <p role="status">{status}</p>}
    </section>
  );
}
