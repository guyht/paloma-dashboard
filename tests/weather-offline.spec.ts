import { test, expect } from '@playwright/test';

test('reuse the visited forecast frame during a feed outage', async ({
  page,
}) => {
  await page.goto('/');
  async function openWeather() {
    await page.getByRole('button', { name: 'Pages' }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
  }
  await openWeather();
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await expect(panel.getByLabel('Direction arrows')).toBeChecked();
  await page.route('**/weather/**', (r) => r.fulfill({ status: 503 }));
  await page.reload();
  await openWeather();
  await expect(panel).toContainText('Cached forecast');
  await expect(panel.getByLabel('Direction arrows')).toBeChecked();
  await panel.getByLabel('Forecast time').fill('12');
  await expect(panel).toContainText('Weather frame unavailable');
  await expect(panel.getByLabel('Direction arrows')).toHaveCount(0);
});
