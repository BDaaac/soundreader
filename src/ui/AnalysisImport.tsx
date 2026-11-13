import { useState } from 'react';
import { importAnalysisArchive } from '../analysis/importArchive';
export function AnalysisImport({
  bookId,
  onImported,
}: {
  bookId: string;
  onImported?: () => void;
}) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="analysis-import">
      <label className="file-button">
        Импорт анализа JSON
        <input
          aria-label="Импорт анализа JSON"
          type="file"
          accept=".json"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setBusy(true);
            try {
              if (file.size > 50_000_000)
                throw new Error('Файл анализа слишком большой.');
              const count = await importAnalysisArchive(
                JSON.parse(await file.text()),
                bookId,
              );
              setStatus(
                'Импортировано ' + count + ' разделов. Автоанализ выключен.',
              );
              onImported?.();
            } catch (err) {
              setStatus(
                err instanceof Error
                  ? err.message
                  : 'Не удалось импортировать анализ.',
              );
            } finally {
              setBusy(false);
              e.target.value = '';
            }
          }}
        />
      </label>
      {status && <p role="status">{status}</p>}
    </div>
  );
}
