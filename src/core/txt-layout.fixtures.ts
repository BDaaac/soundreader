// Synthetic fixtures: no private book text.
export const lineParagraphs = Array.from(
  { length: 20 },
  (_, i) => `Абзац ${i + 1}: герой смотрит на город и продолжает свой путь.`,
);
export const singleNewline =
  lineParagraphs.slice(0, 10).join('\n') +
  '\n\n' +
  lineParagraphs.slice(10).join('\n');
export const wrappedBlocks = Array.from({ length: 5 }, (_, i) =>
  [
    `The traveller crossed the quiet valley on morning ${i + 1} and followed`,
    'the narrow path beside the river where the reeds were moving in',
    'the wind and the distant houses appeared through the early mist',
    'while the light slowly touched the roofs and the road continued',
    'towards the old bridge where a friend was waiting with a letter',
    'and a small bag of provisions.',
  ].join('\n'),
);
export const hardWrapped = wrappedBlocks.join('\n\n');
export const mixed =
  wrappedBlocks[0] +
  '\n\n* * *\n\n' +
  singleNewline +
  '\n\n' +
  wrappedBlocks[1];
