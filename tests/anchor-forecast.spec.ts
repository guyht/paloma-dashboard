import { expect, test } from '@playwright/test';
import { captureChart } from './capture';

test('show a forecast wind advisory at the anchor and expire the prediction', async ({ page }, info) => {
  const start = Date.parse('2026-12-31T20:00:00Z');
  await page.clock.setFixedTime(start);
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: [{ id: 'forecast-watch', droppedAt: new Date(start - 60000).toISOString() }] },
  }));
  await page.route('**/vessels/self/navigation/anchor', route => route.fulfill({
    json: {
      state: { value: 'on', $source: 'hoekens-anchor-alarm' },
      position: { value: { longitude: -79.95, latitude: 9.38 } },
      watchZone: { value: { type: 'circle', radius: 45 } },
      currentRadius: { value: 22, timestamp: new Date(start).toISOString() },
    },
  }));
  await page.route('**/notifications/navigation/anchor', route => route.fulfill({ status: 404 }));
  await page.route('**/weather/manifest.json', async route => {
    const manifest = await (await route.fetch()).json();
    const wind = manifest.layers.wind;
    wind.run = new Date(start).toISOString();
    wind.maxAgeMinutes = 60;
    wind.frames = [0, 3, 6, 15].map(hour => ({
      valid: new Date(start + hour * 3600000).toISOString(), url: 'anchor-wind-' + hour + '.json',
    }));
    await route.fulfill({ json: manifest });
  });
  await page.route('**/weather/anchor-wind-*.json', route => {
    const hour = Number(new URL(route.request().url()).pathname.match(/anchor-wind-(\d+)/)![1]);
    return route.fulfill({ json: { values: Array(320).fill(17 + hour * 3) } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  const watch = page.getByRole('region', { name: 'Anchor watch' });
  await watch.getByText('Forecast wind', { exact: true }).click();
  const threshold = watch.getByRole('spinbutton', { name: 'Advisory threshold (kn)' });
  await threshold.fill('25');
  await watch.getByRole('button', { name: 'Set advisory' }).click();
  const advisory = watch.getByText('Forecast wind 26.0 kn · 31 Dec, 23:00 UTC', { exact: true });
  await expect(advisory).toBeVisible();
  await captureChart(page, 'anchor-forecast-advisory-' + info.project.name);
  await page.getByRole('button', { name: 'Sail', exact: true }).click();
  await expect(advisory).toBeVisible();
  await page.clock.setFixedTime(start + 2 * 3600000);
  await expect(advisory).toHaveCount(0);
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  await watch.getByText('Forecast wind', { exact: true }).click();
  await expect(watch.getByText('Current wind outlook unavailable')).toBeVisible();
  await watch.getByRole('button', { name: 'Turn off' }).click();
  await expect(watch.getByRole('button', { name: 'Turn off' })).toHaveCount(0);
});
