import { captureChart, fixedTraffic, waitForChart } from './capture';
import { expect, test } from '@playwright/test';

test.use({serviceWorkers:'block'});

test('a chart press shows a compact popup next to the chosen point', async ({page, request}) => {
  await page.setViewportSize({width: 390, height: 844});
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await waitForChart(page);
  const warning = page.getByRole('button', {name: 'Acknowledge AIS', exact: true});
  await expect(warning).toBeInViewport();
  const map = page.locator('.maplibregl-canvas');
  const menu = page.getByRole('dialog', {name:'Chart location'});
  const openAt = async (x: number, y: number) => {
    const box = (await map.boundingBox())!;
    const point = {pointerType:'touch', isPrimary:true, clientX:box.x+x, clientY:box.y+y};
    await map.dispatchEvent('pointerdown',point);
    await expect(menu).toBeVisible();
    await map.dispatchEvent('pointerup',point);
    await expect(map).toBeVisible();
    const popup = (await menu.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(popup.width * popup.height / (viewport.width * viewport.height)).toBeLessThanOrEqual(.20);
    expect(Math.min(Math.abs(popup.y - point.clientY), Math.abs(popup.y + popup.height - point.clientY))).toBeLessThan(32);
    await expect(menu).toBeInViewport({ratio:.99});
    await warning.click({trial:true});
    // The popup can flip above its anchor near the bottom of the chart.
    return popup.y + (popup.y < point.clientY - 32 ? popup.height : 0) - box.y;
  };
  const upper = await openAt(160, 155);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  const lower = await openAt(190, 490);
  expect(Math.abs((lower - upper) - (490 - 155))).toBeLessThan(64);
  await menu.getByRole('button', {name:'Close chart location',exact:true}).click();
  await expect(menu).toHaveCount(0);
});

test('inspect the chart, dismiss and create a draft at the chosen location', async ({ page, request }, info) => {
  await fixedTraffic(page, request, -80.8, [], true);
  await page.route('**/signalk/v2/api/resources/routes', r=>r.fulfill({json:{}}));
  await page.goto('/');
  const map = page.locator('.maplibregl-canvas');
  const menu = page.getByRole('dialog', {name:'Chart location'});
  await waitForChart(page);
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
  await waitForChart(page);
  await map.click({button:'right',position});
  await menu.getByText('Add waypoint').click();
  await expect(page.getByLabel('Latitude')).not.toHaveValue('');
  await expect(page.getByLabel('Longitude')).not.toHaveValue('');
  await page.reload();
  await waitForChart(page);
  await map.click({button:'right',position});
  await menu.getByText('Start route').click();
  await expect(page.getByRole('complementary',{name:'Route editor'})).toContainText('1 points');
});
