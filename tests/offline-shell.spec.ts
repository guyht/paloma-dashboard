import { expect, test } from '@playwright/test';
import { captureChart } from './capture';

test('reopen the helm offline and resume live readings after reconnect', async ({
  page,
  context,
}, info) => {
  await page.goto('/');
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  const status = page.locator('.connection');
  await expect(status).toContainText('Connected');
  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(status).toContainText('Disconnected');
    await expect(
      page.getByLabel('Vessel position', { exact: true }),
    ).toHaveCount(0);
    await captureChart(page, 'offline-shell-' + info.project.name);
  } finally {
    await context.setOffline(false);
  }
  await expect(status).toContainText('Connected', { timeout: 15000 });
  await expect(
    page.getByLabel('Vessel position', { exact: true }),
  ).toBeVisible();
});
