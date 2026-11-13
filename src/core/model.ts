export type Format =
  'epub' | 'fb2' | 'txt' | 'mobi' | 'azw3' | 'cbz' | 'fb2.zip';
export interface Chapter {
  id: string;
  bookId: string;
  index: number;
  title: string;
  href: string;
  paragraphs: string[];
  hash: string;
  wordCount: number;
}
export interface Book {
  id: string;
  title: string;
  author: string;
  format: Format;
  fileName: string;
  hash: string;
  importedAt: number;
  chapterCount: number;
  fileSize?: number;
  series?: string;
  favourite?: boolean;
  planned?: boolean;
  deletedAt?: number;
  readingSeconds?: number;
  readingSessions?: number;
  pagesRead?: number;
}
export interface Collection {
  id: string;
  name: string;
  bookIds: string[];
}
export interface Annotation {
  color?: 'gold' | 'green' | 'blue' | 'pink';
  id: string;
  bookId: string;
  kind: 'quote' | 'bookmark';
  chapter: number;
  cfi?: string;
  start: number;
  end: number;
  text: string;
  note: string;
  position?: Position;
  createdAt: number;
}
export interface Position {
  visibleStart?: number;
  visibleEnd?: number;
  snippet?: string;
  bookPage?: number;
  bookPages?: number;
  bookId: string;
  chapter: number;
  paragraph: number;
  /** Index among leaf `<p>` blocks (the OST map unit); EPUB/FB2 only. */
  mapParagraph?: number;
  offset?: number;
  navigation?: boolean;
  cfi?: string;
  page?: number;
  pages?: number;
  fraction?: number;
  updatedAt: number;
  wpm: number;
}
export interface ParsedBook {
  title: string;
  author: string;
  chapters: Omit<Chapter, 'id' | 'bookId'>[];
  hash: string;
  series?: string;
}
