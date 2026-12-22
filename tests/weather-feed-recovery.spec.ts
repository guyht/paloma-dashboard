import { expect, test } from '@playwright/test';
import { fixedTraffic, showChartControls } from './capture';

test.use({ serviceWorkers: 'block' });

for (const scenario of ['wind', 'waves only', 'large wind grid', 'large wave grid', 'waves on reentry', 'no coverage on reentry'] as const) {
test(`Weather keeps the selected forecast through recovery: ${scenario}`, async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (error: Error) => errors.push(error.message));
  const start = Math.floor(Date.now() / 1000) * 1000;
  // Advance the refresh interval without ageing the simulator's stationary fix.
  await page.clock.install({ time: start });
  await page.clock.setFixedTime(start);
  await fixedTraffic(page, request, -79.9, [], true);
  const hours = Array.from({ length: 13 }, (_, i) => start + i * 3600000);
  const uncovered = scenario === 'no coverage on reentry';
  const recoveredOnEntry = scenario === 'waves on reentry' || uncovered;
  const wavesOnly = scenario === 'waves only' || scenario === 'large wave grid' || recoveredOnEntry;
  const large = scenario.startsWith('large');
  const width = large ? 150 : 2;
  if (large) {
    // Recovery must not depend on an archive write completing or on Cache Storage being available.
    await page.addInitScript(() => Object.defineProperty(globalThis, 'caches', { value: undefined }));
  }
  const selected = wavesOnly ? 'wave' : 'wind';
  const layer = (field: string) => ({
    width, height: width, bounds: uncovered ? [-71, 8, -69, 11] : [-81, 8, -79, 11], run: new Date(start).toISOString(),
    frames: hours.map((ms, i) => ({ valid: new Date(ms).toISOString(), url: `test-${field}-${i}.json` })),
  });
  const manifest = {
    v: 1, source: 'Test coastal forecast', maxAgeMinutes: 360,
    layers: { wind: layer('wind'), ...(wavesOnly ? { wave: layer('wave') } : {}) },
  };
  let feed: 'down' | 'missing frame' | 'ready' = 'down';
  let checks = 0;
  let publicRequests = 0;
  let selectedDownloads = 0;
  // Allow only the local simulator and fulfill both public grids in-process.
  await page.route('**/*', route => new URL(route.request().url()).origin === new URL(baseURL!).origin
    ? route.continue() : route.abort());
  await page.route('https://*.open-meteo.com/**', route => {
    publicRequests++;
    if (wavesOnly && !new URL(route.request().url()).hostname.startsWith('marine-')) return route.fulfill({ status: 503 });
    const hourly = {
      time: hours.map(ms => ms / 1000),
      wind_speed_10m: hours.map((_, i) => 10 + i), wind_direction_10m: hours.map(() => 90),
      wave_height: hours.map(() => 1), wave_period: hours.map(() => 5), wave_direction: hours.map(() => 90),
    };
    return route.fulfill({ headers: { 'access-control-allow-origin': '*' },
      json: Array(49).fill({ hourly_units: { wind_speed_10m: 'kn' }, hourly }) });
  });
  await page.route('**/weather/manifest.json', route => {
    expect(route.request().method()).toBe('GET');
    checks++;
    return feed === 'down' ? route.fulfill({ status: 503 }) : route.fulfill({ json: manifest });
  });
  const selectedFrame = `**/weather/test-${selected}-6.json`;
  await page.route('**/weather/test-*.json', route => {
    if (feed !== 'ready') return route.fulfill({ status: 503 });
    const url = route.request().url();
    const wave = url.includes('/test-wave-');
    if (wavesOnly && !wave && !recoveredOnEntry) return route.fulfill({ status: 503 });
    const chosen = url.endsWith(`test-${selected}-6.json`);
    if (chosen && ++selectedDownloads > 1 && large) return route.fulfill({ status: 503 });
    const value = wave ? 2.5 : chosen ? 23 : 8;
    const size = width * width;
    return route.fulfill({ json: { values: Array(size).fill(value), ...(wave ? {} : { north: Array(size).fill(0) }) } });
  });

  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const status = page.locator('.stamp [role=status]');
  const slider = page.getByLabel('Viewing time');
  const camera = page.locator('.chart .canvas[data-view]').first();
  await page.goto('/');
  await showChartControls(page);
  const zoom = async () => Number((await camera.getAttribute('data-view'))?.split(',')[2]);
  const initialZoom = await zoom();
  await button('Zoom in').click();
  await expect.poll(zoom).toBeCloseTo(initialZoom + 1, 3);
  await button('Open Weather').click();
  await expect(status).toContainText('Open-Meteo fallback');
  await expect(status).toContainText(wavesOnly ? '1.0 m' : '10.0 kn');
  expect(publicRequests).toBeGreaterThan(0);
  const initialView = await camera.getAttribute('data-view');
  await button('Open Chart').click();
  await showChartControls(page);
  if (recoveredOnEntry) feed = 'ready';
  const beforeReentry = checks;
  await button('Open Weather').click();
  await expect.poll(() => checks, { message: 'Reopening Weather should probe the boat feed' }).toBeGreaterThan(beforeReentry);
  if (uncovered) {
    await expect(status).toContainText('Open-Meteo fallback');
    await expect(status).toContainText('1.0 m');
    await expect(camera).toHaveAttribute('data-view', initialView!);
    expect(errors).toEqual([]);
    return;
  }
  if (recoveredOnEntry) {
    await expect(status).toContainText('Boat feed');
    await expect(status).toContainText('2.5 m');
    await expect(slider).toHaveValue('0');
    await expect(status.locator('time')).toHaveAttribute('datetime', new Date(start).toISOString());
    await expect(camera).toHaveAttribute('data-view', initialView!);
    expect(errors).toEqual([]);
    return;
  }
  await expect(status).toContainText('Open-Meteo fallback');
  await slider.fill('6');
  await expect(status).toContainText(wavesOnly ? '1.0 m' : '16.0 kn');
  if (wavesOnly) await expect(status).toContainText('5.0 s');
  const valid = new Date(hours[6]).toISOString();
  await expect(status.locator('time')).toHaveAttribute('datetime', valid);
  const view = await camera.getAttribute('data-view');
  const downloads = publicRequests;

  // A valid manifest alone does not make a usable boat forecast.
  feed = 'missing frame';
  await button('Forecast details').click();
  const missing = page.waitForResponse(selectedFrame);
  await button('Retry boat feed').click();
  expect((await missing).status()).toBe(503);
  await expect(page.locator('.forecast-body')).toContainText('Still using Open-Meteo');
  await expect(status).toContainText('Open-Meteo fallback');
  await expect(status).toContainText(wavesOnly ? '1.0 m' : '16.0 kn');
  await button('Forecast details').click();
  await expect(slider).toHaveValue('6');
  await expect(camera).toHaveAttribute('data-view', view!);

  feed = 'ready';
  await page.clock.fastForward(61000);
  await expect(status).toContainText('Boat feed');
  await expect(status).toContainText(wavesOnly ? '2.5 m' : '23.0 kn');
  if (wavesOnly) await expect(status).not.toContainText('5.0 s');
  await expect(status.locator('time')).toHaveAttribute('datetime', valid);
  await expect(slider).toHaveValue('6');
  await expect(camera).toHaveAttribute('data-view', view!);
  expect(publicRequests).toBe(downloads);
  expect(errors).toEqual([]);
  await expect(page.locator('.forecast-body').getByText('Retry boat feed')).toHaveCount(0);
  if (large) expect(selectedDownloads).toBe(1);
});
}
