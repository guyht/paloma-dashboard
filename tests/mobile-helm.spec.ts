import {openRoutes} from './route-picker';
import { test, expect, type Page } from '@playwright/test';

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const sizes = [
  [390, 844],
  [844, 390],
  [320, 568],
  [568, 320],
  [768, 1024],
  [1024, 768],
  [1440, 900],
];

test('navigation and layer menus clear the dock through rotation', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/');
  const chart = page.locator('.chart[data-ready=true]').first();
  await expect(chart).toBeVisible();
  const menu = page.locator('.helm-menu[data-state=open]');
  const nav = page.getByRole('navigation', { name: 'Helm' });
  await expect(nav).toBeVisible();
  for (const trigger of [
    button(page, 'More'),
    button(page, 'Choose weather layer'),
    button(page, 'Timeline options'),
  ]) {
    if (!(await trigger.isVisible()))
      await button(page, 'Open Weather').click();
    await trigger.click();
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await expect(menu).toBeVisible();
      const box = (await menu.boundingBox())!;
      expect(box.width * box.height).toBeLessThanOrEqual(width * height * 0.2);
      expect(box.y + box.height).toBeLessThanOrEqual(
        (await page.locator('footer').boundingBox())!.y,
      );
      await expect(chart).toBeVisible();
      expect(
        await page.evaluate(() => document.body.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
});

test('chart layers use a dedicated page on phones and leave the live chart mounted', async ({page}) => {
  await page.goto('/');
  const chart = page.locator('.chart[data-ready=true]').first();
  await expect(chart).toBeVisible();
  const canvas = await chart.locator('.maplibregl-canvas').elementHandle();
  const trigger = chart.locator('.chart-source');
  await trigger.click();
  const picker = page.getByRole('dialog', {name:'Chart layers'});
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    await expect(picker).toBeVisible();
    const box = (await picker.boundingBox())!;
    if (width < 800 || height < 540) {
      expect(box.width).toBe(width);
      expect(box.y + box.height).toBe(height);
    } else {
      expect(box.width).toBeLessThanOrEqual(width * .42);
      expect(box.x + box.width).toBeCloseTo(width, 0);
    }
    expect(await picker.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect(button(page,'Close chart layers')).toBeInViewport({ratio:1});
    await expect(picker.getByRole('checkbox',{name:'OpenSeaMap seamarks'})).toBeEnabled();
  }
  await button(page,'Close chart layers').click();
  await expect(trigger).toBeFocused();
  expect(await canvas?.evaluate(el=>el.isConnected)).toBe(true);
});

test('a single tap returns to the original panned chart after exploring other pages', async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto('/');
  const chart = page.locator('.chart[data-ready=true]').first();
  await expect(chart).toBeVisible();
  await expect(page.locator('.signal.live')).toBeVisible();
  const move = async () => {
    await page.mouse.move(180, 310);
    await page.mouse.down();
    await page.mouse.move(84, 248, { steps: 6 });
    await page.waitForTimeout(240);
    await page.mouse.up();
    await page.waitForTimeout(350);
  };
  const view = async () => await chart.getAttribute('data-camera');
  const start = await view();
  await move();
  const saved = await view();
  expect(saved).not.toBe(start);
  await button(page, 'Open Weather').click();
  await move();
  expect(await view()).not.toBe(saved);
  await button(page, 'Forecast details').click();
  await expect(page.locator('.forecast-body')).toBeVisible();
  await button(page, 'Open Chart').click();
  await expect.poll(view).toBe(saved);
  await openRoutes(page);
  await button(page, 'Edit on chart').click();
  await move();
  await button(page, 'Route details').click();
  await page.getByRole('navigation').getByRole('button',{name:/^AIS/}).click();
  await expect(page.locator('main')).toHaveAttribute('data-screen', 'Traffic');
  await button(page, 'Open Chart').click();
  await expect.poll(view).toBe(saved);
  await page.getByRole('button',{name:/Live instruments/}).click();
  await expect(page.locator('.rose')).toHaveCount(1);
  await button(page, 'Open Chart').click();
  await expect.poll(view).toBe(saved);
});

test('Center on vessel and Back to live override a saved pan while preserving chart zoom', async ({page}) => {
  await page.goto('/');
  const chart = page.locator('.chart[data-ready=true]').first();
  await expect(chart).toBeVisible();
  await expect(page.locator('.signal.live')).toBeVisible();
  const scale = async () => (await chart.getAttribute('data-camera'))!.split(',').slice(2);
  for (const weather of [true,false]) {
    const saved = await scale();
    await page.mouse.move(180, 310);
    await page.mouse.down();
    await page.mouse.move(84, 248, { steps: 6 });
    await page.mouse.up();
    await expect(chart).toHaveAttribute('data-following','false');
    if (weather) {
      await button(page,'Open Weather').click();
      await button(page,'Center on vessel').click();
      await button(page,'Open Chart').click();
    } else {
      await button(page,'More').click();
      await button(page,'History').click();
      await button(page,'Back to live').click();
    }
    await expect(page.locator('main')).toHaveAttribute('data-screen','Chart');
    await expect(chart).toHaveAttribute('data-following','true');
    await expect.poll(scale).toEqual(saved);
  }
});
