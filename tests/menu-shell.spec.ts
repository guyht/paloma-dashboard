import {openRoutes} from './route-picker';
import { test, expect, type Page, type Locator } from '@playwright/test';
import { captureScreen, fixedTraffic, showChartControls, waitForChart } from './capture';

const button = (parent: Page | Locator, name: string) => parent.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await waitForChart(page);
  await showChartControls(page);
  await expect(button(page, 'Acknowledge AIS')).toBeInViewport();
});

async function verifyMenu(page: Page, name: string, closeName: string) {
  const menu = page.getByRole('dialog', { name, exact: true });
  await expect(menu).toBeVisible();
  const close = button(menu, closeName);
  const box = (await menu.boundingBox())!;
  const exit = (await close.boundingBox())!;
  const screen = page.viewportSize()!;
  expect(box.width, name).toBe(screen.width);
  expect(box.y + box.height, name).toBe(screen.height);
  expect([exit.width, exit.height, box.x + box.width - exit.x - exit.width], name).toEqual([44, 44, 6]);
  await button(page, 'Acknowledge AIS').click({ trial: true });
  return {menu, close, y: exit.y - box.y};
}

test('page, chart-layer, weather and playback menus share a fixed exit', async ({ page }, info) => {
  const canvas = await page.locator('.maplibregl-canvas').elementHandle();
  const more = button(page, 'More');
  await more.click();
  const pages = await verifyMenu(page, 'More', 'Close pages');
  await pages.close.click();
  await expect(more).toBeFocused();
  const chart = page.locator('.chart-source');
  await chart.click();
  const sources = await verifyMenu(page, 'Chart layers', 'Close chart layers');
  await page.keyboard.press('Escape'); await expect(chart).toBeFocused();

  await button(page, 'Open Weather').click();
  const field = button(page, 'Choose weather layer');
  await field.click();
  const weather = await verifyMenu(page, 'Weather layers', 'Close layers');
  await page.keyboard.press('Escape'); await expect(field).toBeFocused();
  const options = button(page, 'Timeline options');
  await options.click();
  const timeline = await verifyMenu(page, 'Timeline options', 'Close playback settings');
  await captureScreen(page, 'shared-playback-' + info.project.name);
  await page.keyboard.press('Escape'); await expect(options).toBeFocused();
  const ys = [pages, sources, weather, timeline].map(menu => menu.y);
  expect(ys).toEqual(ys.map(() => ys[0]));
  expect(await canvas!.evaluate(el => el.isConnected)).toBe(true);
});

test('Routes stays selected in More until switching to AIS', async ({ page }) => {
  const more = button(page, 'More');
  await more.click();
  const menu = page.getByRole('dialog', { name: 'More' });
  await button(menu, 'Routes').click();
  await expect(page.getByRole('complementary', {name: 'Route editor'})).toBeVisible();
  await more.click();
  await expect(button(menu, 'Routes')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Close pages').click();
  const ais = page.getByRole('navigation').getByRole('button', {name:/^AIS/});
  await ais.click();
  await expect(page.getByRole('complementary', {name: 'AIS traffic'})).toBeVisible();
  await expect(ais).toHaveAttribute('aria-current', 'page');
  await expect(more).not.toHaveAttribute('aria-current', 'page');
});

test('route point actions use the shared workspace without changing the draft on Escape', async ({ page }) => {
  await openRoutes(page);
  await button(page, 'New route').click();
  await button(page, 'Edit on chart').click();
  const canvas = page.locator('.chart .canvas');
  const box = (await canvas.boundingBox())!;
  await canvas.click({position: {x: Math.round(box.width * 0.65), y: Math.round(box.height * 0.35)}});
  const point = button(page, 'Route point 1');
  await point.click({ button: 'right' });
  const {menu} = await verifyMenu(page, 'Route point actions', 'Close route point actions');
  await expect(button(menu, 'Move point')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(point).toBeVisible();
  await expect(button(page, 'Back to Routes')).toBeVisible();
});

test('AIS filters open the shared workspace and leave alarms actionable', async ({ page }, info) => {
  await page.locator('.traffic-toggle').click();
  const filters = button(page, 'Traffic filters');
  await filters.click();
  const {menu, close} = await verifyMenu(page, 'Traffic filters', 'Close traffic filters');
  await captureScreen(page, 'shared-traffic-filters-' + info.project.name);
  await menu.getByLabel('Range limit').selectOption('3');
  await close.click();
  await expect(filters).toBeFocused();
  await filters.click();
  await expect(menu.getByLabel('Range limit')).toHaveValue('3');
});

test('a lost fix stays visible while Pages occupies the workspace', async ({ page }) => {
  await button(page, 'More').click();
  await page.clock.setFixedTime(Date.now() + 120_000);
  await expect(page.getByRole('dialog', {name: 'More'})).toBeVisible();
  await expect(page.getByText('Stale GPS fix', {exact: true})).toBeInViewport();
  await button(page, 'Close pages').click();
});
