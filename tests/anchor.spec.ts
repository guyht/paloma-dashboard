import { test, expect } from '@playwright/test';
import { captureChart } from './capture';

test('arm, edit, acknowledge and disarm a provider watch across workspaces', async ({
  page,
  request,
}, info) => {
  const plugin = '/plugins/hoekens-anchor-alarm/';
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await request.post(plugin + 'raiseAnchor', { data: {} });
  await page.goto('/');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  const radius = page.getByLabel('Radius (m)');
  await radius.fill('200');
  await page.getByRole('button', { name: 'Arm watch' }).click();
  await expect(page.getByText('Watch armed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit radius' }).click();
  await radius.fill('18');
  await page.getByRole('button', { name: 'Save radius' }).click();
  await expect(
    page.getByRole('button', { name: 'Acknowledge here' }),
  ).toBeVisible({ timeout: 25000 });
  await page.getByRole('button', { name: 'Acknowledge here' }).click();
  await page.getByRole('button', { name: 'Sail', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Anchor watch' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  await page.getByRole('button', { name: 'Edit radius' }).click();
  await radius.fill('100');
  await page.getByRole('button', { name: 'Save radius' }).click();
  await expect(page.getByText('100 m', { exact: true }).first()).toBeVisible();
  await captureChart(page, 'anchor-' + info.project.name);
  await page.route('**/plugins/hoekens-anchor-alarm/raiseAnchor', (r) =>
    r.fulfill({ status: 403, body: 'Forbidden' }),
  );
  await page.getByRole('button', { name: 'Disarm', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm disarm' }).click();
  await expect(
    page.getByText('Anchor command refused (HTTP 403)'),
  ).toBeVisible();
  await page.unroute('**/plugins/hoekens-anchor-alarm/raiseAnchor');
  await page.getByRole('button', { name: 'Confirm disarm' }).click();
  await expect(page.getByText('Anchor watch off')).toBeVisible();
  expect(errors).toEqual([]);
});
