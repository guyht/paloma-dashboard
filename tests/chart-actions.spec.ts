import { captureChart } from './capture';
import { expect, test } from '@playwright/test';

test('inspect the chart, dismiss and create a draft at the chosen location', async ({ page }, info) => {
  await page.goto('/');
  const map = page.locator('.maplibregl-canvas');
  const menu = page.getByRole('dialog', {name:'Chart location'});
  await expect(map).toBeVisible();
  const box = (await map.boundingBox())!;
  const position = {x:box.width*.32, y:box.height*.38};
  await map.click({button:'right',position});
  await expect(menu).toBeVisible();
  await captureChart(page, 'location-'+info.project.name);
  const input = menu.getByRole('textbox', {name:'Coordinates'});
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {writeText: async (value: string) => sessionStorage.setItem('test-copy',value)},
  }));
  await menu.getByRole('button', {name:'Copy coordinates'}).click();
  await expect(menu.getByRole('status')).toHaveText('Copied');
  expect(await page.evaluate(() => sessionStorage.getItem('test-copy'))).toBe(await input.inputValue());
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await menu.getByRole('button', {name:'Copy coordinates'}).click();
  await expect(menu.getByRole('status')).toHaveText('Copy selected coordinates');
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  const touch = {pointerType:'touch', isPrimary:true, clientX:box.x+position.x, clientY:box.y+position.y};
  await map.dispatchEvent('pointerdown',touch);
  await expect(menu).toBeVisible();
  await map.dispatchEvent('pointerup',touch);
  await menu.getByText('Add note').click();
  await expect(page.getByLabel('Title',{exact:true})).toBeVisible();
  await expect(page.getByText(/° latitude/)).toBeVisible();
  await page.reload();
  await map.click({button:'right',position});
  await menu.getByText('Add waypoint').click();
  await expect(page.getByLabel('Latitude')).not.toHaveValue('');
  await expect(page.getByLabel('Longitude')).not.toHaveValue('');
  await page.reload();
  await map.click({button:'right',position});
  await menu.getByText('Start route').click();
  await expect(page.getByRole('complementary',{name:'Route editor'})).toContainText('1 points');
});
