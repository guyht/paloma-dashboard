import { expect, test } from '@playwright/test';
import { captureChart } from './capture';

test('inspect GPS fields, find instruments by source and handle missing coordinates', async ({
  page,
}, info) => {
  const sample = (value: unknown, source: string) => ({
    value,
    timestamp: new Date().toISOString(),
    $source: source,
  });
  let valid = true;
  await page.route('**/signalk/v1/api/vessels/self', (route) =>
    route.fulfill({
      json: {
        name: 'Paloma',
        navigation: {
          position: sample(
            { latitude: valid ? 9.365 : 95, longitude: -79.915, altitude: 2.5 },
            'gps.receiver',
          ),
        },
        design: {
          length: sample({ overall: 12.5, waterline: 11 }, 'registry'),
        },
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Vessel', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Vessel systems' });
  await panel.getByLabel('View').selectOption('Sensors');
  const search = panel.getByLabel('Find sensor');
  await search.fill(' GPS.Receiver ');
  await expect(panel.getByRole('article')).toHaveCount(1);
  await expect(panel).toContainText('9.36500° latitude · -79.91500° longitude');
  await panel.getByText('Reported fields', { exact: true }).click();
  await expect(panel.locator('pre')).toContainText('"altitude": 2.5');
  await panel.locator('pre').scrollIntoViewIfNeeded();
  await captureChart(page, 'sensor-fields-' + info.project.name);
  valid = false;
  await expect(panel.getByText('Position unavailable')).toBeVisible({
    timeout: 12000,
  });
  await search.fill('length');
  await panel.getByText('Reported fields', { exact: true }).click();
  await expect(panel.locator('pre')).toContainText('"waterline": 11');
  await search.fill('absent');
  await expect(panel.getByText('No matching sensors')).toBeVisible();
});
