import { test, expect, type Page } from '@playwright/test';
import { captureScreen, fixedTraffic, showChartControls } from './capture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page, request }) => {
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('AIS danger', { exact: true })).toBeVisible();
});

test('the page picker inside weather details preserves a forecast when reselecting Weather', async ({page}) => {
  await button(page, 'Open Weather').click();
  const time = page.getByRole('slider', {name: 'Viewing time', exact: true});
  await expect(button(page, 'Choose weather layer')).toBeVisible();
  await time.fill('6');
  await button(page,'Forecast details').click();
  await button(page,'Pages').click();
  const current = page.locator('.pages').getByRole('button', {name:'Weather', exact:true});
  await expect(current).toBeFocused();await current.click();
  await expect(page.locator('.pages')).toHaveCount(0);
  await button(page,'Forecast details').click();
  await expect(time).toHaveValue('6', {timeout: 1800});
});

test('More and Pages use the same full screen without covering warnings', async ({ page }, info) => {
  const menu = page.locator('.pages');
  const more = button(page, 'More');
  const pages = button(page, 'Pages');
  await more.click();
  await expect(menu).toBeVisible();
  await captureScreen(page, 'more-' + info.project.name);
  const box=(await menu.boundingBox())!;
  expect(box.width).toBe(page.viewportSize()!.width);
  expect(box.y+box.height).toBe(page.viewportSize()!.height);
  await expect(menu.getByRole('group', {name: 'Instruments'})).toBeVisible();
  await button(page, 'Acknowledge AIS').click({trial:true});
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await pages.click();
  await expect(menu).toBeVisible();
  await expect.poll(()=>menu.boundingBox()).toEqual(box);
  await menu.getByRole('button', {name: 'Night display'}).click();
  await expect(pages).toBeFocused();
  await more.click();
  await expect(menu.locator('[aria-pressed=true]')).toHaveCount(1);
  await captureScreen(page, 'night-' + info.project.name);
  await button(page, 'Close pages').click();
  await expect(more).toBeFocused();
});

test('compact navigation keeps all destinations tappable and does not select Chart over Routes', async ({page},info) => {
  await button(page,'Open Routes').click();
  await button(page,'More').click();
  const menu = page.locator('.pages');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('button',{name:'Chart',exact:true})).not.toHaveAttribute('aria-pressed','true',{timeout:1500});
  await expect(menu).toContainText('Routes');
  for(const [width,height] of [[320,568],[568,320],[320,350]]) {
    await page.setViewportSize({width,height});
    await expect(menu).toBeInViewport({ratio:0.99});
    await expect(button(page,'Close pages')).toBeInViewport({ratio:1});
    await button(page,'Acknowledge AIS').click({trial:true});
    await captureScreen(page, 'compact-'+width+'-'+height+'-'+info.project.name);
    await expect(menu.locator('time')).toBeInViewport({ratio:1,timeout:1500});
    if (height === 568) {
      await expect(menu.getByRole('button',{name:'Night display'})).toBeInViewport({ratio:1});
      const row = menu.getByRole('group',{name:'Chart tools'}).getByRole('button');
      expect(await row.evaluateAll(items => items.every(item => item.clientHeight <= 62))).toBe(true);
    }
    expect(await menu.evaluate(el => el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    for (const name of ['Chart','Weather','Tides','Waypoints','Chart notes','History','Boat','Energy','Vessel','Night display']) {
      const action = menu.getByRole('button',{name,exact:true});
      await action.scrollIntoViewIfNeeded();
      const box = (await action.boundingBox())!;
      expect(Math.min(box.width,box.height),name).toBeGreaterThanOrEqual(44);
      await action.click({trial:true});
    }
  }
  await page.keyboard.press('Escape');
  await expect(button(page,'Close Routes')).toBeVisible();
});