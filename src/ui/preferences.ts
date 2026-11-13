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
  spread?: boolean;
  volumeKeys?: boolean;
  invertVolumeKeys?: boolean;
  letterSpacing?: number;
}
export const readingDefaults: ReadingPreferences = {
  font: 20,
  theme: 'sepia',
  lineHeight: 1.2,
  margin: 16,
  family: 'PT Serif',
  align: 'justify',
  wake: false,
  mode: 'pages',
  weight: 400,
  hyphenate: true,
  spread: false,
  volumeKeys: true,
  invertVolumeKeys: false,
  letterSpacing: 0,
};
export const themeColors = {
  light: '#f8f9fc',
  sepia: '#f3e8d3',
  dark: '#192131',
  black: '#000000',
};
