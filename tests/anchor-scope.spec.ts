import { expect, test } from '@playwright/test';
import { anchorScope } from '../src/anchor-scope';
import { captureChart } from './capture';

test('calculate scope and a radius estimate only from valid entered measurements', () => {
  expect(anchorScope(undefined, 6)).toBeUndefined();
  expect(anchorScope(30, 0)).toBeUndefined();
  expect(anchorScope(5, 6)).toBeUndefined();
  expect(anchorScope(6, 6, 2)).toEqual({ scope: 1, reach: 0, radius: 2 });
  expect(anchorScope(30, 6, -1)?.radius).toBeUndefined();
  const result = anchorScope(30, 6, 3)!;
  expect(result.scope).toBe(5);
  expect(result.reach).toBeCloseTo(29.39, 2);
  expect(result.radius).toBe(36);
});

test('use measured rode and bow depth to fill the radius without arming', async ({ page }, info) => {
  let commands = 0;
  let armed = false;
  const droppedAt = new Date().toISOString();
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: armed ? [{ id: 'scope-watch', droppedAt }] : [] },
  }));
  await page.route('**/vessels/self/navigation/anchor', route => route.fulfill({
    json: {
      state: { value: 'on', $source: 'hoekens-anchor-alarm' },
      position: { value: { longitude: -79.95, latitude: 9.38 } },
      watchZone: { value: { type: 'circle', radius: 45 } },
      currentRadius: { value: 20, timestamp: new Date().toISOString() },
    },
  }));
  await page.route('**/notifications/navigation/anchor', route => route.fulfill({ status: 404 }));
  await page.route(/\/hoekens-anchor-alarm\/(dropAnchor|setZone)$/, route => {
    commands++;
    return route.fulfill({ status: 500 });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  const watch = page.getByRole('region', { name: 'Anchor watch' });
  await expect(watch.getByText('Anchor watch off')).toBeVisible();
  await watch.getByText('Rode and scope', { exact: true }).click();
  const scope = watch.locator('.watch-scope');
  const estimate = scope.getByRole('status');
  await expect(estimate).toContainText('Enter rode and depth');
  await scope.getByLabel('Rode paid out (m)').fill('5');
  await scope.getByLabel('Seabed to bow roller (m)').fill('6');
  await expect(estimate).toContainText('rode at least as long');
  await scope.getByLabel('Rode paid out (m)').fill('30');
  await expect(estimate).toContainText('Scope 5.0 : 1');
  await expect(estimate).toContainText('Horizontal reach 29.4 m');
  await expect(scope.getByRole('button', { name: 'Fill radius field' })).toHaveCount(0);
  await scope.getByLabel('GPS allowance (m)').fill('3');
  await expect(estimate).toContainText('Radius estimate 36 m');
  await scope.getByRole('button', { name: 'Fill radius field' }).click();
  await expect(watch.getByLabel('Radius (m)', { exact: true })).toHaveValue('36');
  expect(commands).toBe(0);
  await captureChart(page, 'anchor-scope-estimate-' + info.project.name);

  armed = true;
  await expect(watch.getByRole('button', { name: 'Edit radius' })).toBeVisible();
  await scope.getByRole('button', { name: 'Fill radius field' }).click();
  await expect(watch.getByLabel('Radius (m)', { exact: true })).toHaveValue('36');
  await expect(watch.getByRole('button', { name: 'Save radius' })).toBeVisible();
  expect(commands).toBe(0);
});
