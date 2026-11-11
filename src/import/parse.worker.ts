import { parseBook } from './parser';
import type { Format } from '../core/model';
self.onmessage = async (
  e: MessageEvent<{ bytes: ArrayBuffer; format: Format; name: string }>,
) => {
  try {
    self.postMessage({
      ok: true,
      data: await parseBook(
        new Uint8Array(e.data.bytes),
        e.data.format,
        e.data.name,
      ),
    });
  } catch {
    self.postMessage({
      ok: false,
      error:
        'Не удалось разобрать книгу. Проверьте формат и целостность файла.',
    });
  }
};
