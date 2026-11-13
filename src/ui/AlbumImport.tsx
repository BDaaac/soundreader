import { useEffect, useState, useSyncExternalStore } from 'react';
import { FolderOpen, Upload } from 'lucide-react';
import { importAlbum, ostAlbum, type ImportProgress } from '../music/ostAlbum';
import { music } from '../music/controller';
import type { AlbumSummary } from '../music/ost';
const folderProps = { webkitdirectory: '', directory: '' } as Record<
  string,
  string
>;
const mb = (bytes: number) => (bytes / 1048576).toFixed(1).replace('.', ',');
/** Live import status: phase, megabytes done and speed, so a slow phone does not look frozen. */
function Progress({
  progress,
  since,
}: {
  progress: ImportProgress;
  since: number;
}) {
  const seconds = Math.max((Date.now() - since) / 1000, 0.5);
  const phase =
    progress.phase === 'read' ? 'Читаем архив (1/2)' : 'Записываем (2/2)';
  const pct = progress.total
    ? Math.round((progress.done / progress.total) * 100)
    : 0;
  return (
    <div role="status" aria-live="off" data-testid="album-progress">
      <p>
        {phase}: {mb(progress.done)} из {mb(progress.total)} МБ · {pct}%
        {progress.phase === 'write' && ` · ${mb(progress.done / seconds)} МБ/с`}
      </p>
      <progress value={progress.done} max={progress.total || 1} />
    </div>
  );
}
function Summary({ summary }: { summary: AlbumSummary }) {
  return (
    <p className="album-summary" data-testid="album-summary">
      Треков: {summary.tracks} · стингеров: {summary.stingers} · глав:{' '}
      {summary.chapters} · сцен: {summary.scenes} · нет в альбоме:{' '}
      {summary.missing.length}
      {summary.broken > 0 && ` · ошибок в карте: ${summary.broken}`}
      {summary.missing.length > 0 && (
        <small title={summary.missing.join(', ')}>
          {' '}
          ({summary.missing.slice(0, 4).join(', ')}
          {summary.missing.length > 4 ? '…' : ''})
        </small>
      )}
    </p>
  );
}
/** Settings › Музыка: the user's OST album with an explicit scene→track map. */
export function AlbumImport() {
  const sound = useSyncExternalStore(music.subscribe, music.getSnapshot);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [progress, setProgress] = useState<ImportProgress>();
  const [since, setSince] = useState(0);
  useEffect(() => {
    if (!music.getSnapshot().album) void music.restoreAlbum();
  }, []);
  async function add(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true);
    setError('');
    setDone(false);
    setProgress(undefined);
    setSince(Date.now());
    let phase = '';
    try {
      await music.pause();
      await importAlbum(files, (p) => {
        if (p.phase !== phase) {
          phase = p.phase;
          setSince(Date.now());
        }
        setProgress(p);
      });
      if (!(await music.restoreAlbum()))
        throw new Error('Альбом сохранён, но не открылся. Повторите импорт.');
      setDone(true);
    } catch (e) {
      setError(
        e instanceof DOMException
          ? 'Не удалось записать альбом. Проверьте свободное место.'
          : e instanceof Error
            ? e.message
            : 'Не удалось импортировать альбом.',
      );
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  }
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    void add(Array.from(e.target.files ?? []));
    e.target.value = '';
  };
  return (
    <section className="music-import" aria-label="Альбом книги">
      <h3>Альбом книги</h3>
      <p className="hint">
        Папка с library.json, chapters.json и tracks/. Музыка пойдёт по карте
        сцен, а подбор по анализу останется запасным вариантом.
      </p>
      <label className="file-button">
        <FolderOpen size={18} aria-hidden="true" />
        {busy ? 'Сохраняем альбом…' : 'Выбрать папку альбома'}
        <input
          aria-label="Выбрать папку альбома"
          type="file"
          multiple
          disabled={busy}
          {...folderProps}
          onChange={pick}
        />
      </label>
      <label className="file-button">
        <Upload size={18} aria-hidden="true" />
        Альбом в ZIP или файлами
        <input
          aria-label="Альбом в ZIP или файлами"
          type="file"
          multiple
          accept=".zip,.json,.ogg,.opus,.mp3,.m4a,.wav,audio/*,application/zip"
          disabled={busy}
          onChange={pick}
        />
      </label>
      {busy && (
        <>
          <p role="status">
            Импортируем альбом. Не закрывайте приложение и не гасите экран.
          </p>
          {progress && <Progress progress={progress} since={since} />}
        </>
      )}
      {done && <p role="status">Альбом сохранён на устройстве.</p>}
      {error && <p role="alert">{error}</p>}
      {sound.album && ostAlbum.summary && (
        <>
          <Summary summary={ostAlbum.summary} />
          <button
            className="danger quiet"
            onClick={() => {
              if (confirm('Удалить альбом с этого устройства?'))
                void music.clearAlbum().catch(() => {});
            }}
          >
            Удалить альбом
          </button>
        </>
      )}
    </section>
  );
}
