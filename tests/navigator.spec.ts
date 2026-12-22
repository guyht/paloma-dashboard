import {openRoutes} from './route-picker';
import { test, expect, type Page } from '@playwright/test';
import { captureScreen, fixedTraffic, showChartControls } from './capture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page, request }) => {
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('AIS danger', { exact: true })).toBeVisible();
});

test('the bottom navigation preserves a forecast when reselecting Weather', async ({page}) => {
  await button(page, 'Open Weather').click();
  const time = page.getByRole('slider', {name: 'Viewing time', exact: true});
  await expect(button(page, 'Choose weather layer')).toBeVisible();
  await time.fill('6');
  await button(page,'Forecast details').click();
  await button(page,'Open Weather').click();
  await expect(page.locator('.forecast-body')).toBeVisible();
  await button(page,'Forecast details').click();
  await expect(time).toHaveValue('6', {timeout: 1800});
});

test('More stays compact and keeps warnings accessible in day and night', async ({ page }, info) => {
  const menu = page.locator('.pages');
  const more = button(page, 'More');
  await more.click();
  await expect(menu).toBeVisible();
  await captureScreen(page, 'more-' + info.project.name);
  const box=(await menu.boundingBox())!;
  const {width,height} = page.viewportSize()!;
  expect(box.width * box.height).toBeLessThanOrEqual(width * height * .2);
  await expect(button(page,'Routes')).toBeVisible();
  await button(page, 'Acknowledge AIS').click({trial:true});
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await more.click();
  await expect(menu).toBeVisible();
  await expect.poll(()=>menu.boundingBox()).toEqual(box);
  await menu.getByRole('button', {name: 'Night display'}).click();
  await expect(more).toBeFocused();
  await more.click();
  await expect(button(page,'Day display')).toBeVisible();
  await captureScreen(page, 'night-' + info.project.name);
  await button(page, 'Close pages').click();
  await expect(more).toBeFocused();
});

test('compact navigation keeps all destinations tappable and does not select Chart over Routes', async ({page},info) => {
  await openRoutes(page);
  await button(page,'More').click();
  const menu = page.locator('.pages');
  await expect(menu).toBeVisible();
  await expect(button(page,'Open Chart')).not.toHaveAttribute('aria-current','page');
  await expect(button(page,'Routes')).toHaveAttribute('aria-pressed','true');
  for(const [width,height] of [[320,568],[568,320],[320,350]]) {
    await page.setViewportSize({width,height});
    await expect(menu).toBeInViewport({ratio:0.99});
    await expect(button(page,'Close pages')).toBeInViewport({ratio:1});
    await button(page,'Acknowledge AIS').click({trial:true});
    await captureScreen(page, 'compact-'+width+'-'+height+'-'+info.project.name);
    await expect(page.locator('.status-bar time')).toBeInViewport({ratio:1});
    for (const name of ['Chart','Weather','Boat']) {
      await button(page,'Open '+name).click({trial:true});
    }
    expect(await menu.evaluate(el => el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    for (const name of ['Tides','Waypoints','Chart notes','History','Routes','Night display']) {
      const action = menu.getByRole('button',{name,exact:true});
      await action.scrollIntoViewIfNeeded();
      const box = (await action.boundingBox())!;
      expect(Math.min(box.width,box.height),name).toBeGreaterThanOrEqual(44);
      await action.click({trial:true});
    }
  }
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Route editor')).toBeVisible();
});