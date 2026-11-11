export type Format = 'epub' | 'fb2' | 'txt';
export interface Chapter {
  id: string;
  bookId: string;
  index: number;
  title: string;
  href: string;
  paragraphs: string[];
  hash: string;
  wordCount: number;
  chunks: { start: number; end: number; wordCount: number }[];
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
}
export interface Position {
  bookId: string;
  chapter: number;
  paragraph: number;
  offset?: number;
  navigation?: boolean;
  cfi?: string;
  page?: number;
  updatedAt: number;
  wpm: number;
}
export interface ParsedBook {
  title: string;
  author: string;
  chapters: Omit<Chapter, 'id' | 'bookId'>[];
  hash: string;
}
