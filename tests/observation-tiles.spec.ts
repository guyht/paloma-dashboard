import { openForecastDetails } from './weather-panel';
import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';
test.use({ serviceWorkers: 'block' });

test('overlay Signal K radar and lightning tiles while keeping the base chart and forecast time separate', async ({ page }, info) => {
  const catalogue = '/signalk/v2/api/resources/charts';
  const radarId = 'nws-radar-caribbean';
  const lightningId = 'eumetsat-lightning';
  const observations = [
    { id: radarId, name: 'NWS Caribbean' },
    { id: lightningId, name: 'EUMETSAT' },
  ];
  const tiles = (id: string) => '/signalk/chart-tiles/' + id + '/{z}/{x}/{y}';
  await page.route('**' + catalogue, async route => {
    const base = await (await route.fetch()).json();
    const overlays = Object.fromEntries(observations.map(({ id, name }) => [
      id, { identifier: id, name, format: 'png', url: tiles(id) },
    ]));
    await route.fulfill({ json: { ...base, ...overlays } });
  });
  await page.route('**/signalk/chart-tiles/' + radarId + '/**', route =>
    route.fulfill({ path: 'test-server/sensors/satellite.png', contentType: 'image/png' }),
  );
  await page.route('**/signalk/chart-tiles/' + lightningId + '/**', route =>
    route.fulfill({ status: 503, body: 'Tile initially unavailable' }),
  );
  await page.goto('/');
  await showChartControls(page);
  const sources = page.getByRole('button', { name: /Chart sources$/ });
  await expect(sources).toContainText('Colón');
  await sources.click();
  const radar = page.getByRole('checkbox', { name: 'Radar · NWS Caribbean' });
  const lightning = page.getByRole('checkbox', { name: 'Lightning · EUMETSAT' });
  const painted = page.waitForResponse(response => response.ok() && response.url().includes('/chart-tiles/' + radarId + '/'));
  await radar.check();
  await painted;
  await expect(sources).toContainText('Colón');
  await expect(page.getByText('NWS Caribbean · Observation time unavailable', { exact: true })).toBeVisible();
  await lightning.check();
  await expect(page.getByText('EUMETSAT · Some tiles unavailable', { exact: true })).toBeVisible();
  await sources.click();
  await captureChart(page, 'signal-k-observation-tiles-' + info.project.name);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  const weather = page.getByRole('complementary', { name: 'Weather forecast' });
  await weather.getByLabel('Viewing time').fill('6');
  await expect(page.locator('.observation-caption')).toHaveCount(0);
  await sources.click();
  await expect(radar).toBeDisabled();
  await page.getByRole('button', { name: 'Close chart layers' }).click();
  await weather.getByRole('button', { name: 'Back to now' }).click();
  await sources.click();
  await expect(radar).toBeChecked();
  await expect(page.getByText('NWS Caribbean · Observation time unavailable', { exact: true })).toBeVisible();
  await radar.uncheck();
  await expect(page.getByText('NWS Caribbean · Observation time unavailable', { exact: true })).toHaveCount(0);
});
