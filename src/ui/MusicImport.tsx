import { useState } from 'react';
import { Upload } from 'lucide-react';
import { importMusic } from './importMusic';
import { music } from '../music/controller';
export function MusicImport() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  async function add(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true);
    setError('');
    setDone(false);
    try {
      await music.pause();
      await importMusic(files);
      if (!(await music.connect(true)))
        throw new Error(
          'Библиотека сохранена, но не удалось включить её. Попробуйте подключить заново.',
        );
      setDone(true);
    } catch (e) {
      setError(
        e instanceof DOMException
          ? 'Не удалось записать музыку. Проверьте свободное место и доступ к хранилищу браузера.'
          : e instanceof Error
            ? e.message
            : 'Не удалось импортировать музыку.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="music-import"
      aria-label="Импорт музыкальной библиотеки"
    >
      {'showDirectoryPicker' in window && (
        <button type="button" onClick={() => void music.connect()}>
          Выбрать папку музыки
        </button>
      )}
      <label className="file-button">
        <Upload size={18} aria-hidden="true" />
        {busy ? 'Сохраняем музыку…' : 'Импортировать ZIP'}
        <input
          aria-label="Импортировать ZIP"
          type="file"
          accept=".zip"
          disabled={busy}
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </label>
      <label className="file-button">
        Выбрать файлы библиотеки
        <input
          aria-label="Выбрать файлы библиотеки"
          type="file"
          multiple
          accept=".json,audio/*,.opus,.ogg,.wav,.mp3,.m4a,.flac"
          disabled={busy}
          onChange={(e) => {
            void add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </label>
      <p className="hint">
        ZIP с library.json, ambient.json и аудио. Или выберите оба JSON и все
        аудиофайлы вместе. Музыка будет доступна без интернета.
      </p>
      {busy && (
        <p role="status">Импортируем библиотеку. Не закрывайте приложение.</p>
      )}
      {done && <p role="status">Библиотека сохранена на устройстве.</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
