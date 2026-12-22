import { test, expect } from '@playwright/test';
import { captureChart, showChartControls } from './capture';
test('reopen a recorded fix and export the voyage', async ({ page }, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Recorded tracks' });
  await expect(panel.getByRole('button', { name: 'Export GPX' })).toBeVisible({
    timeout: 15000,
  });
  await page.reload();
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Export GPX' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.gpx$/);
  await captureChart(page, 'history-' + info.project.name);
  await page.getByRole('button', { name: 'Back to live' }).click();
  await showChartControls(page);
  await expect(
    page.getByRole('complementary', { name: 'Instruments' }),
  ).toBeVisible();
});
