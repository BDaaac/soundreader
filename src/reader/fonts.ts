import ptCyr from '@fontsource/pt-serif/files/pt-serif-cyrillic-400-normal.woff2?url';
import ptLat from '@fontsource/pt-serif/files/pt-serif-latin-400-normal.woff2?url';
import litCyr from '@fontsource/literata/files/literata-cyrillic-400-normal.woff2?url';
import litLat from '@fontsource/literata/files/literata-latin-400-normal.woff2?url';
import golosCyr from '@fontsource/golos-text/files/golos-text-cyrillic-400-normal.woff2?url';
import golosLat from '@fontsource/golos-text/files/golos-text-latin-400-normal.woff2?url';
const faces = [
  ['PT Serif', ptCyr, ptLat],
  ['Literata', litCyr, litLat],
  ['Golos Text', golosCyr, golosLat],
];
export const readerFontCSS = faces
  .map(
    ([name, cyr, lat]) =>
      `@font-face{font-family:"${name}";src:url("${new URL(cyr, location.href).href}");font-display:swap;unicode-range:U+0400-052F;}@font-face{font-family:"${name}";src:url("${new URL(lat, location.href).href}");font-display:swap;unicode-range:U+0000-00FF,U+2000-206F;}`,
  )
  .join('');
