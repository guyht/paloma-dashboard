import { openForecastDetails } from './weather-panel';
import { waveVectors } from '../src/weather-arrows';
import { test, expect } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';
import {
  radarScans,
  lightningTime,
  nearbyReports,
} from '../src/marine-reports';

test('swell from west travels east and missing or calm seas have no arrows', () => {
  const vectors = waveVectors(
    { values: [1, 0, 2, 1] },
    { values: [270, 90, null, 0] },
  );
  expect(vectors?.values[0]).toBeCloseTo(1);
  expect(vectors?.north?.[0]).toBeCloseTo(0);
  expect(vectors?.values.slice(1, 3)).toEqual([null, null]);
  expect(vectors?.north?.[3]).toBe(-1);
  expect(waveVectors({ values: [1] })).toBeUndefined();
});

test('observations reject expired scans and distant reports', () => {
  const now = Date.UTC(2026, 11, 12, 18, 30);
  const radar = {
    host: 'https://tilecache.rainviewer.com',
    radar: { past: [{ path: '/v2/radar/abc', time: now / 1000 - 1800 }] },
  };
  expect(() => radarScans(radar, now)).toThrow();
  expect(
    lightningTime(new TextEncoder().encode('GLM:20263461830').buffer),
  ).toBe(now);
  const row = '42058 14.114 -75.949 2026 12 12 17 50 90 12 14 2.5 8';
  expect(nearbyReports(row, [-80, 9.5], now)[0]).toMatchObject({
    wind: 23,
    gust: 27,
    waves: 2.5,
    period: 8,
  });
  expect(nearbyReports(row, [-80, 9.5], now + 7200000)).toEqual([]);
  expect(nearbyReports(row, [0, 0], now)).toEqual([]);
});

for (const buoyFile of ['absent', 'stalled']) {
  test(`separate onboard wind from local regional reports when the buoy file is ${buoyFile}`, async ({ page }) => {
    const now = Date.now();
    await page.clock.setFixedTime(new Date(now)); // Avoid a five-minute refresh during the stall.
    const station = (stationId: string, minutes: number, speedMps: number | null) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [-80, 9.5] },
      properties: { stationId, valid: new Date(now - minutes * 60000).toISOString(),
        observationType: 'airport', speedMps, directionFromTrue: 60 },
    });
    await page.route('**/weather/ndbc.txt', r => {
      if (buoyFile === 'absent') return r.fulfill({ status: 404 });
      // Leave the request pending until the app's timeout aborts it.
    });
    await page.route('**/weather/observations/manifest.json', r => r.fulfill({ json: {
      measuredWind: { status: 'available', url: 'wind-points.json', maxAgeMinutes: 30 },
    } }));
    await page.route('**/weather/observations/wind-points.json', r => r.fulfill({ json: {
      type: 'FeatureCollection', features: [station('FRESH', 10, 6), station('OLD', 40, 5),
        station('MISSING', 5, null), station('FUTURE', -5, 4)],
    } }));
    await page.goto('/');
    await waitForChart(page);
    await page.getByRole('button', { name: 'Open Weather' }).click();
    await openForecastDetails(page);
    const reports = page.locator('.reports');
    await reports.getByRole('button', { name: 'Stations' }).click();
    await expect(reports).toContainText('Onboard now');
    await expect(reports).toContainText('Regional reports');
    await expect(reports).toContainText('METAR FRESH', { timeout: 20000 });
    await expect(reports).toContainText('Wind 12 kn from 60°');
    await expect(reports).not.toContainText(/METAR (OLD|MISSING|FUTURE)/);
  });
}

test.describe('intercepted public fallback', () => {
test.use({ serviceWorkers: 'block' });
test('sailing outlook works without Signal K weather and toggles observed radar', async ({
  page,
  hasTouch,
  browserName,
}, info) => {
  test.slow();
  const headers = { 'access-control-allow-origin': '*' };
  let requests = 0;
  const centres: number[][] = [];
  let width = 0;
  await page.route('**/weather/manifest.json', (r) =>
    r.fulfill({ status: 404 }),
  );
  await page.route('https://*.open-meteo.com/**', (r) => {
    requests++;
    const q = new URL(r.request().url()).searchParams;
    const lon = q.get('longitude')!.split(',').map(Number);
    width = Math.max(...lon) - Math.min(...lon);
    centres.push([lon[24], Number(q.get('latitude')!.split(',')[24])]);
    const time = Array.from(
      { length: 73 },
      (_, i) => (Math.floor(Date.now() / 3600000) + i) * 3600,
    );
    const sample = {
      hourly_units: {
        wind_speed_10m: 'kn',
        wind_gusts_10m: 'kn',
        ocean_current_velocity: 'km/h',
      },
      hourly: {
        time,
        ...Object.fromEntries(
          q
            .get('hourly')!
            .split(',')
            .map((k) => [
              k,
              time.map(
                (_, i) =>
                  ({
                    wind_speed_10m: i >= 40 ? 25 : 15,
                    wind_direction_10m: 330,
                    wind_gusts_10m: i >= 40 ? 31 : 19,
                    ocean_current_velocity: 1.852,
                    ocean_current_direction: 90,
                    wave_height: 1.4,
                    swell_wave_period: 8,
                    swell_wave_direction: 270,
                  })[k] ?? 1,
              ),
            ]),
        ),
      },
    };
    return r.fulfill({
      headers,
      json: q
        .get('latitude')!
        .split(',')
        .map(() => sample),
    });
  });
  await page.route('https://api.rainviewer.com/**', (r) =>
    r.fulfill({
      headers,
      json: {
        host: 'https://tilecache.rainviewer.com',
        radar: {
          past: [
            {
              path: '/v2/radar/old',
              time: Math.floor(Date.now() / 1000) - 3600,
            },
            {
              path: '/v2/radar/abc',
              time: Math.floor(Date.now() / 1000) - 600,
            },
          ],
        },
      },
    }),
  );
  await page.route('https://tilecache.rainviewer.com/**', (r) =>
    r.fulfill({
      headers,
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  await page.goto('/');
  await showChartControls(page);
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click();
  await click('Open Weather');
  await expect(page.locator('.stamp')).toContainText('Open-Meteo fallback');
  // Allow the 450 ms refresh debounce to expire with the compact inspector in place.
  await page.waitForTimeout(800);
  const camera = (await page.locator('.canvas[data-view]').first().getAttribute('data-view'))!
    .split(',').map(Number);
  const step = width / 6;
  for (const centre of centres) {
    // The camera, not the centre of the canvas behind the dock, selects the grid.
    centre.forEach((n, i) => expect(Math.abs(n - camera[i])).toBeLessThanOrEqual(step / 2 + .001));
  }
  expect(requests).toBe(2);
  await expect(page.getByLabel('Weather field legend')).toBeVisible();
  await openForecastDetails(page);
  await expect(page.getByText('Boat feed', {exact:true})).toHaveCount(0);
  await expect(page.locator('.time-inspector')).toContainText('Forecast sample point');
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await expect(
    panel.getByRole('button', { name: 'Forecast now' }).locator('strong'),
  ).toHaveText(['15', '19', '1.4']);
  await expect(panel).toContainText('Wind from 330° true');
  const direction = panel
    .getByRole('button', { name: 'Forecast now' })
    .locator('[title]');
  await expect(direction).toHaveAttribute('title', 'Toward 150° true');
  const layer = async (name: string) => {
    await click('Choose weather layer');
    await page.getByRole('dialog', { name: 'Weather layers' })
      .getByRole('button', { name, exact: true }).click();
  };
  await expect(panel.getByLabel('Sailing outlook')).toBeInViewport({
    ratio: 1,
  });
  await captureChart(page, 'sailing-weather-' + info.project.name);
  async function swipe(start: number, end: number, y: number) {
    const client = await page.context().newCDPSession(page);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: start, y }],
    });
    for (let step = 1; step <= 10; step++) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: start + ((end - start) * step) / 10, y }],
      });
    }
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await client.detach();
  }
  const axis = panel.getByLabel('Viewing time');
  async function seek(hour: string) {
    await click('Forecast details');
    await axis.fill(hour);
    await openForecastDetails(page);
  }
  const departure = (h: number) =>
    panel.getByRole('button', {
      name: 'Forecast in ' + h + ' hours',
      exact: true,
    });
  if (hasTouch && browserName === 'chromium') {
    const strip = panel.locator('.outlook .hours');
    const box = (await strip.boundingBox())!;
    await swipe(box.x + box.width - 15, box.x + 15, box.y + box.height / 2);
    await expect
      .poll(() => strip.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(30);
    await expect(axis).toHaveValue('0');
    // Change time while the swipe is still coasting.
  } else {
    await departure(3).focus();
    await page.keyboard.press('ArrowRight');
    await expect(axis).toHaveValue('6');
    await expect(departure(6)).toBeFocused();
  }
  await seek('48');
  await expect(departure(48)).toBeInViewport({ ratio: 0.99 });
  await expect(departure(48)).toHaveAttribute('aria-pressed', 'true');
  await expect(departure(48).locator('strong')).toHaveText(['25', '31', '1.4']);
  await expect(departure(48)).toHaveAccessibleDescription(/UTC.*Toward 150°/);
  await captureChart(page, 'departure-' + info.project.name);
  await seek('49');
  await expect(departure(49)).toHaveAttribute('aria-pressed', 'true');
  await layer('Waves');
  await openForecastDetails(page);
  await expect(departure(49)).toBeInViewport({ ratio: 0.99 });
  await expect(departure(49).locator('strong').first()).toHaveText('1.4');
  await departure(51).click();
  await expect(axis).toHaveValue('51');
  await layer('Wind');
  await axis.fill('0');
  await openForecastDetails(page);
  await expect(departure(6)).toBeInViewport({ ratio: 0.99 });
  await click('Forecast in 6 hours');
  await expect(panel.getByLabel('Viewing time')).toHaveValue('6');
  await layer('Current');
  await expect(page.locator('canvas.weather-arrows')).toBeVisible();
  await openForecastDetails(page);
  await expect(panel).toContainText('Current toward 90° true');
  await expect(panel.getByLabel('Sailing outlook')).toContainText('Flow kn');
  await expect(panel).toContainText('1.0 kn');
  await expect(direction).toHaveAttribute('title', 'Toward 90° true');
  await click('Forecast details');
  const flow = page.locator('canvas.current-flow');
  await expect(flow).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(flow).toBeHidden();
  await expect(page.locator('canvas.weather-arrows')).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(flow).toBeVisible();
  await captureChart(page, 'current-' + info.project.name);
  await layer('Swell');
  await openForecastDetails(page);
  await expect(flow).toHaveCount(0);
  await expect(panel.getByLabel('Sailing outlook')).toContainText('Period s');
  await expect(panel).toContainText(/Swell period · 8(.0)? s/);
  await expect(direction).toHaveAttribute('title', 'Toward 90° true');
  await click('Forecast details');
  const arrows = page.locator('canvas.weather-arrows');
  await expect(arrows).toBeVisible();
  await captureChart(page, 'swell-' + info.project.name);
  await openForecastDetails(page);
  await panel.getByLabel('Direction arrows').uncheck();
  await expect(arrows).toHaveCount(0);
  await panel.getByLabel('Direction arrows').check();
  await click('Forecast details');
  await expect(arrows).toBeVisible();
  await panel.evaluate((element) => (element.scrollTop = 0));
  expect(requests).toBe(2);
  const tile = page.waitForRequest('**/v2/radar/abc/**');
  await layer('Radar');
  await expect(page.getByLabel('Weather field legend')).toHaveCount(0);
  await tile;
  await expect(page.getByLabel('Radar history')).toBeVisible();
  const scale = panel.getByRole('group', { name: 'Rain reflectivity in dBZ' });
  await openForecastDetails(page);
  await expect(scale).toBeInViewport({ ratio: 1 });
  await click('Forecast details');
  await expect(page.locator('.observation-caption')).toHaveCount(2);

  const slider = page.getByLabel('Radar scan');
  const box = (await slider.boundingBox())!;
  const drag = async (reverse: boolean) => {
    const left = box.x + 6,
      right = box.x + box.width - 6,
      y = box.y + box.height / 2;
    if (hasTouch && browserName === 'chromium') {
      await swipe(reverse ? right : left, reverse ? left : right, y);
      return;
    }
    await page.mouse.move(reverse ? right : left, y);
    await page.mouse.down();
    await page.mouse.move(reverse ? left : right, y, { steps: 12 });
    await page.mouse.up();
  };
  await drag(true);

  await expect(page.getByLabel('Radar history').getByText(/Past scan/)).toBeVisible();
  await captureChart(page, 'rain-echoes-' + info.project.name);
  await drag(false);
  await expect(slider).toHaveValue('1');
  await click('Play radar');
  await expect(slider).toHaveValue('0');
  await click('Latest');
  await expect(page.getByLabel('Radar history').getByText(/Past scan/)).toHaveCount(0);
  await click('Forecast');
  await expect(page.locator('.observation-caption')).toHaveCount(0);
  await expect(scale).toHaveCount(0);
  await expect(panel.getByLabel('Viewing time')).toHaveValue('6');
  await expect(panel.getByLabel('Weather field', {exact:true})).toHaveValue('swell');
  const initial = width;
  await click('Zoom out');
  await page.waitForTimeout(320);
  await click('Zoom out');
  await expect.poll(() => width).toBeGreaterThan(initial);
  await expect(panel.getByLabel('Viewing time')).toHaveAttribute(
    'max',
    /7[012]/,
  );
  await captureChart(page, 'forecast-area-' + info.project.name);
});
});
