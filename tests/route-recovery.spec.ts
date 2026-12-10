import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('save a recovered edit independently of its source route', async ({
  page,
  request,
}) => {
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
  const plan = page.getByRole('button', { name: 'Plan', exact: true });
  const name = page.getByLabel('Route name', { exact: true });
  const selector = page.getByLabel('Saved routes');
  await plan.click();
  await selector.selectOption(id);
  const copyName = 'Revised ' + id;
  await name.fill(copyName);
  await page.getByRole('button', { name: 'Reverse' }).click();
  await page.reload();
  await plan.click();
  await expect(name).toHaveValue(copyName);
  await expect(selector).toHaveValue('');
  await page.getByRole('button', { name: 'Save route', exact: true }).click();
  await expect(page.getByText('Route saved', { exact: true })).toBeVisible();
  const stored = await (await request.get(catalogue)).json();
  expect(stored[id].name).toBe(source.name);
  expect(stored[id].feature.geometry).toEqual(source.feature.geometry);
  const copyId = await selector.inputValue();
  expect(copyId).not.toBe(id);
  expect(stored[copyId].feature.geometry.coordinates).toEqual(
    [...source.feature.geometry.coordinates].reverse(),
  );
  await page.reload();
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
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(page.getByLabel('Route name', { exact: true })).toHaveValue(
    'New route',
  );
  await expect(page.getByText(/Draft recovered/)).toHaveCount(0);
});
