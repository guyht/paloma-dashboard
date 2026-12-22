import {reviewRoute} from './route-picker';
import { expect, test } from '@playwright/test';
import { captureChart } from './capture';

test('identify shared, separate and undated forecast runs in passage planning', async ({
  page,
}, info) => {
  await page.clock.setFixedTime(new Date('2026-12-10T16:30:00Z'));
  await page.route('**/signalk/v2/api/resources/routes', r => r.fulfill({json: {
    trial: { name: 'Forecast trial', feature: { type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: [[-79.9,9.36],[-79.86,9.4]] } } },
  }}));
  await page.route('**/weather/manifest.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    manifest.layers.wind.run = '2026-12-10T16:00:00Z';
    manifest.layers.gust.run = '2026-12-10T11:00:00-05:00';
    manifest.layers.wave.run = '2026-12-09T18:00:00Z';
    manifest.layers.gust.maxAgeMinutes = 15;
    delete manifest.layers.current.run;
    await route.fulfill({ json: manifest });
  });
  await page.goto('/');
  await reviewRoute(page);
  const panel = page.getByRole('complementary', { name: 'Passage planning' });
  await expect(
    panel.getByText('Simulated coastal forecast', { exact: true }),
  ).toBeVisible();
  await panel.getByText('Forecast issue times', { exact: true }).click();
  await expect(
    panel.getByText('wind, gust · 10 Dec, 16:00 UTC · 30 min old'),
  ).toBeVisible();
  await expect(
    panel.getByText('waves · 9 Dec, 18:00 UTC · 22 h old'),
  ).toBeVisible();
  await expect(panel.getByText('current · Issue time unknown')).toBeVisible();
  await expect(panel.getByText('Stale run (gust, wave)')).toBeVisible();
  await panel.getByText('Stale run (gust, wave)').scrollIntoViewIfNeeded();
  await captureChart(page, 'passage-forecast-issues-' + info.project.name);
});
