const plural = new Intl.PluralRules('ru');
export function chapterCount(count: number) {
  const form = plural.select(count);
  return `${count} ${form === 'one' ? 'глава' : form === 'few' ? 'главы' : 'глав'}`;
}
