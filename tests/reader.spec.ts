import { expect,test } from '@playwright/test';
import { fixtureEpub } from './fixture';
test('EPUB import, pagination, chapter navigation and reload restore position',async({page})=>{
 await page.goto('/');await page.getByLabel('Добавить книгу').setInputFiles({name:'fixture.epub',mimeType:'application/epub+zip',buffer:fixtureEpub()});
 await expect(page.getByRole('button',{name:'Следующая страница'})).toBeEnabled();
 await expect(page.getByRole('navigation',{name:'Оглавление'}).getByRole('button')).toHaveCount(2);
 const before=await page.getByTestId('position').textContent();await page.getByRole('button',{name:'Следующая страница'}).click();await expect(page.getByTestId('position')).not.toHaveText(before!);
 await page.getByRole('navigation',{name:'Оглавление'}).getByRole('button',{name:'Глава 2',exact:true}).click();await expect(page.getByTestId('position')).toContainText('Раздел 2');await page.getByRole('button',{name:'Следующая страница'}).click();
 await expect(page.getByTestId('position')).not.toHaveText('Раздел 2 · Абзац 1');const saved=await page.getByTestId('position').textContent();await page.reload();await expect(page.getByRole('button',{name:'Следующая страница'})).toBeEnabled();await expect(page.getByTestId('position')).toHaveText(saved!);
 await page.getByRole('button',{name:'Предыдущая страница'}).click();await expect(page.getByTestId('position')).not.toHaveText(saved!);
});
