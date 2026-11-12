import type { Theme } from '../reader/ReaderView';
export const themeNames: Record<Theme, string> = {
  light: 'День',
  sepia: 'Сепия',
  dark: 'Ночь',
  black: 'Чёрная',
};
export interface ReadingPreferences {
  font: number;
  theme: Theme;
  lineHeight: number;
  margin: number;
  family: 'PT Serif' | 'Literata' | 'Golos Text';
  align: 'left' | 'justify';
  wake: boolean;
  mode: 'pages' | 'scroll';
  weight: number;
  hyphenate: boolean;
}
export const readingDefaults: ReadingPreferences = {
  font: 20,
  theme: 'light',
  lineHeight: 1.7,
  margin: 24,
  family: 'PT Serif',
  align: 'left',
  wake: false,
  mode: 'pages',
  weight: 400,
  hyphenate: true,
};
export const themeColors = {
  light: '#f8f9fc',
  sepia: '#f3e8d3',
  dark: '#192131',
  black: '#000000',
};
