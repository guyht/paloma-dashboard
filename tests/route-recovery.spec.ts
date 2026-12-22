import {chooseRoute} from './route-picker';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';

test('save a recovered edit independently of its source route', async ({
  page,
  request,
}, info) => {
  const id = randomUUID();
  const catalogue = '/signalk/v2/api/resources/routes';
  const source = {
    name: 'Harbour exit',
    feature: {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [-61, 12],
          [-61.1, 12.1],
        ],
      },
    },
  };
  const seed = await request.put(catalogue + '/' + id, { data: source });
  expect(seed.ok()).toBeTruthy();
  await page.goto('/');
  const plan = page.getByRole('button', { name: 'Open Routes', exact: true });
  const name = page.getByLabel('Route name', { exact: true });
  const selector = page.locator('[data-editor-id]');
  await showChartControls(page);
  await plan.click();
  await chooseRoute(page,id);
  const copyName = 'Revised ' + id;
  await name.fill(copyName);
  await page.getByText('Route options',{exact:true}).click();
  await page.getByRole('button', { name: 'Reverse' }).click();
  const stop = page.getByRole('button', { name: /^WP 2/ });
  await stop.click();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await page.reload();
  await showChartControls(page);
  await plan.click();
  await expect(name).toHaveValue(copyName);
  await expect(selector).toHaveAttribute('data-editor-id','');
  await expect(stop).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Cancel placement' })).toHaveCount(0);
  await stop.scrollIntoViewIfNeeded();
  await captureChart(page, 'restored-selection-' + info.project.name);
  await page.getByRole('button', { name: 'Save route', exact: true }).click();
  await expect(page.getByText('Route saved', { exact: true })).toBeVisible();
  const stored = await (await request.get(catalogue)).json();
  expect(stored[id].name).toBe(source.name);
  expect(stored[id].feature.geometry).toEqual(source.feature.geometry);
  const copyId = await selector.getAttribute('data-editor-id') as string;
  expect(copyId).not.toBe(id);
  expect(stored[copyId].feature.geometry.coordinates).toEqual(
    [...source.feature.geometry.coordinates].reverse(),
  );
  await page.reload();
  await showChartControls(page);
  await plan.click();
  await expect(name).toHaveValue('New route');
});

test('ignore invalid stored draft geometry', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      'paloma-route-draft-v1:',
      JSON.stringify({ name: 'Invalid', points: [[0, 120]] }),
    );
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
  await expect(page.getByLabel('Route name', { exact: true })).toHaveValue(
    'New route',
  );
  await expect(page.getByText(/Draft recovered/)).toHaveCount(0);
});

test('recover draft points when the selected stop is unavailable', async ({ page }) => {
  await page.goto('/');
  for (const selected of [undefined, 9]) {
    await page.evaluate((index) => {
      sessionStorage.setItem('paloma-route-draft-v1:', JSON.stringify({
        name: 'Coastal approach',
        points: [[-61, 12], [-61.1, 12.1]],
        selected: index,
      }));
    }, selected);
    await page.reload();
    await showChartControls(page);
    await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
    await expect(page.getByLabel('Route name', { exact: true })).toHaveValue('Coastal approach');
    const points = page.getByRole('button', { name: /^WP \d/ });
    await expect(points).toHaveCount(2);
    await expect(points.first()).toHaveAttribute('aria-pressed', 'false');
    await expect(points.last()).toHaveAttribute('aria-pressed', 'false');
  }
});

for (const recovery of ['in the open editor', 'after reload']) {
  test('retry a new route after a truncated reply ' + recovery, async ({ page, request }, info) => {
    const name = 'Bay approach ' + randomUUID();
    await page.goto('/');
    await showChartControls(page);
    await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
    await page.getByLabel('Route name', { exact: true }).fill(name);
    const chart = page.locator('.canvas');
    await waitForChart(page);
    await chart.click({ position: { x: 60, y: 140 } });
    await chart.click({ position: { x: 180, y: 200 } });
    const writes: string[] = [];
    await page.route('**/resources/routes/*', async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      writes.push(route.request().url());
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      if (writes.length === 1) return route.fulfill({ response, body: '{' });
      await route.fulfill({ response });
    });
    const save = page.getByRole('button', { name: 'Save route', exact: true });
    await save.click();
    const notice = page.getByText('Save unconfirmed. Check the connection and retry.');
    await expect(notice).toBeVisible();
    await expect(page.locator('[data-editor-id]')).toHaveAttribute('data-editor-id','');
    if (recovery === 'after reload') {
      await page.reload();
      await showChartControls(page);
      await page.getByRole('button', { name: 'Open Routes', exact: true }).click();
      const recovered = page.getByText(/Draft recovered after an unconfirmed save/);
      await expect(recovered).toBeVisible();
      await recovered.scrollIntoViewIfNeeded();
      await captureChart(page, 'recovered-route-save-' + info.project.name);
    } else {
      await notice.scrollIntoViewIfNeeded();
      await captureChart(page, 'retry-route-save-' + info.project.name);
    }
    await save.click();
    await expect(page.getByText('Route saved', { exact: true })).toBeVisible();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toBe(writes[0]);
    const routes = await (await request.get('/signalk/v2/api/resources/routes')).json();
    expect(Object.keys(routes).filter(id => routes[id].name === name)).toEqual([
      await page.locator('[data-editor-id]').getAttribute('data-editor-id') as string,
    ]);
  });
}
