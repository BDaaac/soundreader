import { zipSync, strToU8 } from 'fflate';
export function fixtureEpub() {
  const files: Record<string, Uint8Array> = {
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
    'OEBPS/book.opf': strToU8(
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">test</dc:identifier><dc:title>Тестовая история</dc:title><dc:language>ru</dc:language><dc:creator>SoundReader</dc:creator></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
    ),
    'OEBPS/nav.xhtml': strToU8(
      '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">Глава 1</a></li><li><a href="c2.xhtml">Глава 2</a></li></ol></nav></body></html>',
    ),
  };
  for (let c = 1; c <= 2; c++)
    files[`OEBPS/c${c}.xhtml`] = strToU8(
      `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Глава ${c}</title></head><body><h1>Глава ${c}</h1>${Array.from({ length: 45 }, (_, i) => `<p>Абзац ${i + 1}. ${'Это вымышленная тестовая история о прогулке у моря и тихом городе. '.repeat(7)}</p>`).join('')}</body></html>`,
    );
  return Buffer.from(zipSync(files));
}
