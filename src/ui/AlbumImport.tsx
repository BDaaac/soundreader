import { useEffect, useState, useSyncExternalStore } from 'react';
import { FolderOpen, Upload } from 'lucide-react';
import { importAlbum, ostAlbum } from '../music/ostAlbum';
import { music } from '../music/controller';
import type { AlbumSummary } from '../music/ost';
const folderProps = { webkitdirectory: '', directory: '' } as Record<
  string,
  string
>;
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
  useEffect(() => {
    if (!music.getSnapshot().album) void music.restoreAlbum();
  }, []);
  async function add(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true);
    setError('');
    setDone(false);
    try {
      await music.pause();
      await importAlbum(files);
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
        <p role="status">Импортируем альбом. Не закрывайте приложение.</p>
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
