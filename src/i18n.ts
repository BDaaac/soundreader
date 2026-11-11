export const ru = {
  library: 'Библиотека',
  settings: 'Настройки',
  importBook: 'Добавить книгу',
  next: 'Следующая страница',
  prev: 'Предыдущая страница',
  chapters: 'Оглавление',
  scene: 'Сцена',
  map: 'Карта главы',
  empty: 'Положите сюда первую историю',
  importHint:
    'Перетащите EPUB, FB2 или TXT. Книги сохраняются только на этом устройстве.',
  loading: 'Открываем книгу…',
  light: 'Светлая',
  dark: 'Тёмная',
  sepia: 'Сепия',
  fontSize: 'Размер текста',
  close: 'Закрыть',
  noAudio:
    'Музыка появится позже. Сейчас можно читать и изучать настроение сцен.',
};
export type TranslationKey = keyof typeof ru;
export const en: Record<TranslationKey, string> = {
  library: 'Library',
  settings: 'Settings',
  importBook: 'Add book',
  next: 'Next page',
  prev: 'Previous page',
  chapters: 'Contents',
  scene: 'Scene',
  map: 'Chapter map',
  empty: 'Bring your first story',
  importHint: 'Drop an EPUB, FB2 or TXT. Books stay on this device.',
  loading: 'Opening book…',
  light: 'Light',
  dark: 'Dark',
  sepia: 'Sepia',
  fontSize: 'Text size',
  close: 'Close',
  noAudio: 'Music is coming later. Read and explore scene moods now.',
};
export const t = (key: TranslationKey) => ru[key];
