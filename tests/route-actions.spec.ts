import {openRoutes} from './route-picker';
import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
import { captureChart, captureScreen, fixedTraffic, showChartControls, waitForChart } from './capture';
test('point menu, shortcuts, exit and resume a route draft', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await openRoutes(page);
  await page.getByRole('button', { name: 'New route', exact: true }).click();
  const editOnChart = page.getByRole('button', { name: 'Edit on chart', exact: true });
  await editOnChart.click();
  const canvas = page.locator('.canvas');
  for (const [x, y] of [
    [0.2, 0.66],
    [0.45, 0.42],
    [0.74, 0.36],
  ]) {
    const box = (await canvas.boundingBox())!;
    await canvas.click({ position: { x: x * box.width, y: y * box.height } });
  }
  const pins = page.locator('.handles.route .pin');
  await expect(pins).toHaveCount(3);
  const name = page.getByLabel('Route name', { exact: true });
  await name.fill('South channel ' + info.project.name);
  const point = pins.nth(1);
  if (info.project.use.hasTouch) await point.tap();
  else await point.click({ button: 'right' });
  const dialog = page.getByRole('dialog', { name: 'Route point actions' });
  await expect(dialog).toContainText('WP 2');
  await captureChart(page, 'point-menu-' + info.project.name);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const flag = page.getByLabel('Selected route point', { exact: true });
  await expect(flag).toBeVisible();
  const wp = (await flag.boundingBox())!;
  for (const distance of await page.locator('.handles.route span').all()) {
    const leg = (await distance.boundingBox())!;
    expect(
      leg.x >= wp.x + wp.width || leg.x + leg.width <= wp.x ||
      leg.y >= wp.y + wp.height || leg.y + leg.height <= wp.y,
    ).toBe(true);
  }
  if (info.project.use.hasTouch) await point.tap();
  else await point.click({ button: 'right' });
  await dialog.getByRole('button', { name: 'Delete point' }).click();
  await expect(pins).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(pins).toHaveCount(3);
  await point.click();
  await page.keyboard.press('Delete');
  await expect(pins).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(pins).toHaveCount(0);
  await expect(page.getByRole('complementary', {name: 'Route editor'})).toBeVisible();
  await page.keyboard.press('Escape');
  await showChartControls(page);
  await openRoutes(page);
  await expect(name).toHaveValue('South channel ' + info.project.name);
  await editOnChart.click();
  await expect(pins).toHaveCount(2);
  await expect(name).toHaveValue('South channel ' + info.project.name);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(pins).toHaveCount(0);
  await showChartControls(page);
  await openRoutes(page);
  await page.getByRole('button', { name: 'Save & go' }).click();
  await expect(
    page.getByRole('button', { name: 'Activate route' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('complementary', { name: 'Passage planning' }),
  ).toHaveCount(0);
  await showChartControls(page);
  await openRoutes(page);
  await expect(name).toHaveValue('New route');
});

test.describe('intercepted route catalogue', () => {
test.use({ serviceWorkers: 'block' });
async function seedCluster(page: Page, request: APIRequestContext) {
  await fixedTraffic(page, request, -79.9496, [], true);
  const route = (name: string, lon: number) => ({
    name,
    feature: {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [-80.03, 9.52],
          [lon, 9.25],
        ],
      },
    },
  });
  await page.route('**/signalk/v2/api/resources/routes', (r) =>
    r.fulfill({
      json: {
        north: route('North channel', -79.6),
        ...Object.fromEntries(Array.from({length: 9}, (_, n) =>
          [`passage-${n}`, route(`Passage ${n + 1}`, -79.61 - n * .02)])),
        south: route('South channel', -79.8),
      },
    }),
  );
  await page.goto('/');
  await waitForChart(page);
  const warning = page.getByRole('button', {name: 'Acknowledge AIS', exact: true});
  await expect(warning).toBeInViewport();
  return warning;
}

test('a crowded route flag opens the shared menu without moving or starting the route', async ({
  page, request,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const warning = await seedCluster(page, request);
  await showChartControls(page);
  const writes: string[] = [];
  page.on('request', r => { if (!['GET', 'HEAD'].includes(r.method())) writes.push(r.method()); });
  const chart = page.getByRole('button', { name: 'Open Chart', exact: true });
  await expect(chart).toHaveAttribute('aria-current', 'page');
  const name = page.getByLabel('Route name', { exact: true });
  const flag = page.getByRole('button', { name: '11 routes here', exact: true }).first();
  await expect(flag).toBeVisible();
  const canvas = page.locator('.chart .canvas');
  const original = await page.locator('canvas.maplibregl-canvas').elementHandle();
  const view = await canvas.getAttribute('data-view');
  await flag.click();
  await captureScreen(page, 'routes-here-' + info.project.name);
  const menu = page.getByRole('dialog', {name: 'Routes here', exact: true});
  await expect(menu).toBeVisible({timeout: 2_000});
  await expect(menu.getByRole('button', {name: 'North channel Start', exact: true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(flag).toBeFocused();
  await expect(canvas).toHaveAttribute('data-view', view!);
  await expect(name).toHaveCount(0);

  await flag.click();
  const opened = await menu.elementHandle();
  await page.setViewportSize({width: 320, height: 350});
  await expect(menu).toBeInViewport({ratio: .99});
  expect(await menu.evaluate((el, first) => el === first, opened)).toBe(true);
  const box = (await menu.boundingBox())!;
  expect(box.width).toBe(300);
  expect(box.height).toBeLessThanOrEqual(350 * .2);
  expect(box.y + box.height).toBeLessThanOrEqual((await page.locator('.helm-footer').boundingBox())!.y);
  const close = menu.getByRole('button', {name: 'Close routes here', exact: true});
  const exit = await close.boundingBox();
  const south = menu.getByRole('button', {name: 'South channel Start', exact: true});
  await south.scrollIntoViewIfNeeded();
  await expect(south).toBeInViewport({ratio: 1});
  expect(await close.boundingBox()).toEqual(exit);
  await warning.click({trial: true});
  await captureScreen(page, 'routes-here-short-' + info.project.name);
  await south.click();
  await expect(menu).toHaveCount(0);
  await page.getByRole('button',{name:'Open route South channel'}).click();
  await expect(name).toHaveValue('South channel');
  await expect(page.getByRole('button', {name:'More',exact:true})).toHaveAttribute('aria-current', 'page');
  await expect(canvas).toBeHidden();
  expect(await page.locator('canvas.maplibregl-canvas').evaluate((el, first) => el === first, original)).toBe(true);
  await page.setViewportSize({width: 390, height: 844});
  await page.getByRole('button', {name: 'Find route', exact: true}).click();
  await page.getByRole('button', {name: 'North channel · 2 points', exact:true}).click();
  await expect(name).toHaveValue('North channel');
  expect(writes).toEqual([]);
});

test('Routes here survives the wide chart rail folding to the compact dock', async ({page, request}) => {
  await page.setViewportSize({width: 1024, height: 768});
  await seedCluster(page, request);
  await page.getByRole('button', {name: '11 routes here', exact: true}).first().click();
  const menu = page.getByRole('dialog', {name: 'Routes here', exact: true});
  const opened = await menu.elementHandle();
  await page.setViewportSize({width: 320, height: 568});
  await expect(page.locator('main')).toHaveClass(/\bfocused\b/);
  await expect(menu).toBeVisible({timeout: 2_000});
  expect(await menu.evaluate((el, first) => el === first, opened)).toBe(true);
  await menu.getByRole('button', {name: 'Close routes here', exact: true}).click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Show controls', exact: true})).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeFocused();
});

test('closing Routes here after unfolding focuses the recreated flag', async ({page, request}) => {
  await page.setViewportSize({width: 1024, height: 768});
  await seedCluster(page, request);
  const flag = page.getByRole('button', {name: '11 routes here', exact: true}).first();
  const original = await flag.elementHandle();
  await flag.click();
  const menu = page.getByRole('dialog', {name: 'Routes here', exact: true});
  await page.setViewportSize({width: 320, height: 568});
  await expect(page.locator('main')).toHaveClass(/\bfocused\b/);
  await expect.poll(() => original!.evaluate(el => el.isConnected)).toBe(false);
  await page.setViewportSize({width: 1024, height: 768});
  await expect(page.locator('main')).not.toHaveClass(/\bfocused\b/);
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(flag).toBeFocused({timeout: 2_000});
});

test('tap a saved endpoint to preview just that route and return without starting navigation', async ({
  page, request,
}, info) => {
  // A late warning can resize the chart between measuring the leg and tapping it.
  await fixedTraffic(page, request, -79.9512);
  await page.route('**/signalk/v2/api/resources/routes', (route) =>
    route.fulfill({
      json: {
        crossing: {
          name: 'Across the bay',
          feature: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [
                [-80.08, 9.29],
                [-79.74, 9.29],
              ],
            },
          },
        },
      },
    }),
  );
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT') writes.push(request.url());
  });
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('AIS danger', { exact: true })).toBeVisible();
  const start = page.getByRole('button', { name: 'Start · Across the bay' });
  const finish = page.getByRole('button', { name: 'Finish · Across the bay' });
  await expect(start).toBeVisible();
  await expect(finish).toBeVisible();
  const chart = page.locator('.chart');
  await expect(chart).toHaveAttribute('data-saved-leg-visible','false');
  const zoom = async () => (await chart.getAttribute('data-camera'))?.split(',')[2];
  const before = await zoom();
  await start.click();
  await expect(chart).toHaveAttribute('data-saved-leg-visible','true');
  await expect(page.getByRole('group',{name:'Selected route'})).toContainText('Across the bay');
  await expect(page.getByRole('button',{name:'Open Chart'})).toHaveAttribute('aria-current','page');
  await page.getByRole('button',{name:'Hide route'}).click();
  await expect(chart).toHaveAttribute('data-saved-leg-visible','false');
  await expect.poll(zoom).toBe(before);
  await finish.click();
  await page.getByRole('button',{name:'Open route Across the bay'}).click();
  await expect(page.getByLabel('Route name', { exact: true })).toHaveValue(
    'Across the bay',
  );
  await page.getByRole('button', { name: 'Review passage' }).click();
  await expect(
    page.getByRole('button', { name: 'Activate route' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await showChartControls(page);
  await expect(start).toBeVisible();
  await expect.poll(zoom).toBe(before);
  const sources = page.locator('.chart-source');
  await sources.click();
  const layer = page.getByRole('checkbox', { name: 'Saved routes' });
  const closeLayers = page.getByRole('button', {name: 'Close chart layers'});
  await layer.uncheck();
  await closeLayers.click();
  await expect(start).toHaveCount(0);
  await sources.click();
  await layer.check();
  await closeLayers.click();
  await expect(start).toBeVisible();
  expect(writes).toEqual([]);
});
});