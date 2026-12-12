import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';
test('point menu, shortcuts, exit and resume a route draft', async ({
  page,
}, info) => {
  await page.goto('/');
  await waitForChart(page);
  const routes = page.getByRole('button', { name: 'Open Routes', exact: true });
  await routes.click();
  await page.getByRole('button', { name: 'New route', exact: true }).click();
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
  await captureChart(page, 'point-menu-' + info.project.name);
  await dialog.getByRole('button', { name: 'Delete point' }).click();
  await expect(pins).toHaveCount(2);
  await page.keyboard.press('Control+z');
  await expect(pins).toHaveCount(3);
  await point.click();
  await page.keyboard.press('Delete');
  await expect(pins).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(pins).toHaveCount(0);
  await routes.click();
  await expect(pins).toHaveCount(2);
  await expect(name).toHaveValue('South channel ' + info.project.name);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(pins).toHaveCount(0);
  await routes.click();
  await page.getByRole('button', { name: 'Save & go' }).click();
  await expect(
    page.getByRole('button', { name: 'Activate route' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('complementary', { name: 'Passage planning' }),
  ).toHaveCount(0);
  await routes.click();
  await expect(name).toHaveValue('New route');
});

test('switch routes from a shared flag when recentering on the boat', async ({
  page,
}, info) => {
  const route = (name: string, lon: number) => ({
    name,
    feature: {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [-80.08, 9.4],
          [lon, 9.25],
        ],
      },
    },
  });
  await page.route('**/signalk/v2/api/resources/routes', (r) =>
    r.fulfill({
      json: {
        north: route('North channel', -79.6),
        south: route('South channel', -79.8),
      },
    }),
  );
  await page.goto('/');
  await waitForChart(page);
  const chart = page.getByRole('button', { name: 'Open Chart', exact: true });
  await expect(chart).toHaveAttribute('aria-current', 'page');
  const name = page.getByLabel('Route name', { exact: true });
  const flag = page
    .getByRole('button', { name: '2 routes here', exact: true })
    .first();
  await expect(flag).toBeVisible();
  await captureChart(page, 'saved-routes-' + info.project.name);
  await flag.click();
  await page
    .getByRole('button', { name: 'North channel', exact: true })
    .click();
  await expect(name).toHaveValue('North channel');
  await expect(chart).toHaveAttribute('aria-current', 'page');
  await captureChart(page, 'edit-on-chart-' + info.project.name);
  await page.getByRole('button', { name: 'Find route', exact: true }).click();
  await flag.click();
  const canvas = page.locator('.canvas');
  const old = await canvas.getAttribute('data-view');
  await page
    .getByRole('button', { name: 'Center on vessel', exact: true })
    .click();
  await expect.poll(() => canvas.getAttribute('data-view')).not.toBe(old);
  await captureChart(page, 'choose-route-' + info.project.name);
  await page
    .locator('.choices')
    .getByRole('button', { name: 'South channel', exact: true })
    .click();
  await expect(name).toHaveValue('South channel');
});

test('tap a saved leg on Chart and return without starting navigation', async ({
  page,
}, info) => {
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
  await waitForChart(page);
  const start = page.getByRole('button', { name: 'Start · Across the bay' });
  const finish = page.getByRole('button', { name: 'Finish · Across the bay' });
  await expect(start).toBeVisible();
  await expect(finish).toBeVisible();
  const canvas = page.locator('.canvas');
  const zoom = async () => (await canvas.getAttribute('data-view'))?.split(',')[2];
  const before = await zoom();
  const a = (await start.boundingBox())!;
  const b = (await finish.boundingBox())!;
  const x = a.x + a.width / 2 + (b.x - a.x) * 0.35;
  const y = a.y + a.height / 2;
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(page.getByLabel('Route name', { exact: true })).toHaveValue(
    'Across the bay',
  );
  await page.getByRole('button', { name: 'Review passage' }).click();
  await expect(
    page.getByRole('button', { name: 'Activate route' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(start).toBeVisible();
  await expect.poll(zoom).toBe(before);
  const sources = page.locator('.chart-source');
  await sources.click();
  const layer = page.getByRole('checkbox', { name: 'Saved routes' });
  await layer.uncheck();
  await sources.click();
  await expect(start).toHaveCount(0);
  await sources.click();
  await layer.check();
  await sources.click();
  await expect(start).toBeVisible();
  expect(writes).toEqual([]);
});
