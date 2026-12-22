import { openForecastDetails } from './weather-panel';
import {reviewRoute} from './route-picker';
import { test, expect } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';
test('inspect a forecast field, scrub time and return to now', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await expect(panel).toContainText('Simulated coastal forecast');
  await expect(panel.getByLabel('Direction arrows')).toBeChecked();
  await panel.getByLabel('Direction arrows').uncheck();
  await panel.getByLabel('Weather field').selectOption('swell');
  await expect(panel.getByLabel('Direction arrows')).toHaveCount(0);
  await expect(panel.getByText(/^Swell period · [0-9.]+ s$/)).toBeVisible();
  const swellDirection = panel.getByText(/^Swell direction · [0-9]+°$/);
  await expect(swellDirection).toBeVisible();
  await swellDirection.scrollIntoViewIfNeeded();
  await captureChart(page, 'point-swell-' + info.project.name);
  await panel.getByLabel('Viewing time').fill('5');
  await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
  await expect(panel.locator('.conditions > strong')).toHaveText(/^\d+\.\d m$/);
  const pin = page.getByRole('img', { name: 'Picked weather point' });
  await expect(pin).toBeVisible();
  const callout = page.locator('.weather-point-reading');
  await expect(callout).toBeVisible();
  await expect(callout).toHaveText((await panel.locator('.conditions > strong').textContent())!.trim());
  await expect.poll(() => callout.evaluate((node: HTMLElement) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    node.style.pointerEvents = 'auto';
    const top = document.elementFromPoint(x + width / 2, y + height / 2);
    node.style.removeProperty('pointer-events');
    return node.contains(top);
  })).toBe(true);
  await expect(panel.getByText(/° [0-9.]+′ N · [0-9]+° [0-9.]+′ W/)).toBeVisible();
  const reset = panel.getByRole('button', { name: 'Use vessel position' });
  await reset.scrollIntoViewIfNeeded();
  await captureChart(page, 'picked-location-' + info.project.name);
  await reset.click();
  await expect(pin).toHaveCount(0);
  await expect(callout).toHaveCount(0);
  await expect(panel.getByRole('heading', { name: 'Vessel position' })).toBeVisible();
  await panel.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(panel.getByLabel('Viewing time')).not.toHaveValue('5');
  await panel.getByRole('button', { name: 'Back to now' }).click();
  await expect(panel.getByLabel('Viewing time')).toHaveValue(/^[01]$/);
  await captureChart(page, 'weather-' + info.project.name);
});

test('station predictions retain the source datum and reject a mismatched pair', async ({
  page,
}) => {
  const station = {
    name: 'Colón bench station',
    id: 'bench/colon',
    longitude: -79.9,
    latitude: 9.36,
  };
  const now = Date.now();
  const levels = Array.from({ length: 12 }, (_, i) => ({
    time: new Date(now + i * 600000).toISOString(),
    level: 1 + i / 10,
  }));
  let mismatch = false;
  await page.route('**/tides/**', (route) => {
    const url = new URL(route.request().url());
    const data = url.pathname.endsWith('/timeline')
      ? { station, datum: 'Chart datum', units: 'meters', timeline: levels }
      : url.pathname.endsWith('/extremes')
        ? {
            station,
            datum: mismatch ? 'Other datum' : 'Chart datum',
            units: 'meters',
            extremes: [{ ...levels.at(-1), high: true, low: false }],
          }
        : [station];
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  async function open(label: string) {
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages' }).click();
    await page.getByRole('button', { name: label, exact: true }).click();
  }
  await open('Tides');
  await expect(
    page.getByRole('img', { name: 'Predicted tide heights' }),
  ).toBeVisible();
  await expect(page.getByText('High · 2.10 m')).toBeVisible();
  await open('Chart');
  mismatch = true;
  await open('Tides');
  await expect(page.getByText('Tide predictions unavailable')).toBeVisible();
});

test('compare passage departures using a saved Signal K route', async ({
  request,
  page,
}) => {
  const id = 'a6249334-24f0-45d9-a3b0-4f032d005345';
  await request.put('/signalk/v2/api/resources/routes/' + id, {
    data: {
      name: 'Forecast trial',
      feature: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [-79.9, 9.36],
            [-79.86, 9.4],
            [-79.82, 9.43],
          ],
        },
      },
    },
  });
  await page.goto('/');
  await reviewRoute(page,id);
  const panel = page.getByRole('complementary', { name: 'Passage planning' });
  await expect(panel).toContainText(/Wind \d+\.\d kn/);
  const original = await panel.locator('article p').first().textContent();
  await panel
    .getByRole('combobox', { name: 'Departure', exact: true })
    .selectOption({ label: 'In 2 hours' });
  await expect(panel.locator('article p').first()).not.toHaveText(original!);
});

test('activate a saved route on the simulator course service', async ({
  page,
  request,
}, info) => {
  const id = '5be2d8b0-6846-4b3f-bacd-13a93a17626f';
  await request.put('/signalk/v2/api/resources/routes/' + id, {
    data: {
      name: 'Activation trial',
      feature: {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [-79.91, 9.38],
            [-79.87, 9.45],
          ],
        },
      },
    },
  });
  await page.goto('/');
  await reviewRoute(page,id);
  await page.getByRole('button', { name: 'Activate route' }).click();
  await expect(page.getByText('Route active', { exact: true })).toBeVisible({
    timeout: 12000,
  });
  const result = await (
    await request.get('/signalk/v2/api/vessels/self/navigation/course')
  ).json();
  expect(result.activeRoute.href).toBe('/resources/routes/' + id);
  const stop = page.getByRole('button', { name: 'Stop following route' });
  await stop.click();
  await page.getByRole('button', { name: 'Keep following' }).click();
  await stop.click();
  const confirm = page.getByRole('button', { name: 'Confirm stop route' });
  await confirm.scrollIntoViewIfNeeded();
  await captureChart(page, 'stop-route-' + info.project.name);
  await confirm.click();
  await expect(page.getByText('Route stopped', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Activate route' }),
  ).toBeVisible({ timeout: 12000 });
  expect(
    (await request.get('/signalk/v2/api/resources/routes/' + id)).ok(),
  ).toBe(true);
});

test.describe('intercepted forecast publication', () => {
// WebKit's offline shell can otherwise bypass the fixture during revalidation.
test.use({ serviceWorkers: 'block' });
test('Back to now clears forecasts outside the field coverage window', async ({
  page,
}, info) => {
  let startHours = 3;
  // One model publication must keep the same valid times across frame checks.
  const issuance = Date.now();
  await page.route('**/weather/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = await response.json();
    const wind = manifest.layers.wind;
    wind.frames = wind.frames
      .slice(0, 3)
      .map((frame: { url: string }, index: number) => ({
        ...frame,
        valid: new Date(
          issuance + (startHours + index * 3) * 3600000,
        ).toISOString(),
      }));
    await route.fulfill({ json: manifest });
  });
  await page.goto('/');
  async function openWeather() {
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages' }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
    await openForecastDetails(page);
  }
  await openWeather();
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  const slider = panel.getByLabel('Viewing time');
  const legend = page.getByLabel('Weather field legend');
  await expect(panel).toContainText('Forecast window');
  await expect(legend).toHaveCount(0);
  await slider.fill('6');
  await expect(legend).toBeVisible();
  await panel.getByRole('button', { name: 'Back to now' }).click();
  await expect(slider).toBeFocused();
  await expect(panel).toContainText('No forecast for this time');
  await expect(legend).toHaveCount(0);
  await panel.getByText(/Forecast window/).scrollIntoViewIfNeeded();
  await captureChart(page, 'forecast-window-' + info.project.name);
  startHours = -12;
  await page.reload();
  await openWeather();
  await expect(panel).toContainText('Forecast window');
  await expect(legend).toHaveCount(0);
  await expect(panel.getByText(/Forecast valid/)).toHaveCount(0);
});
});

test('advance live radar scans and clear expired coverage', async ({
  page,
}, info) => {
  const start = Date.now();
  await page.clock.setFixedTime(new Date(start));
  await page.route('**/weather/manifest.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    const wind = manifest.layers.wind;
    manifest.layers.radar = {
      ...wind,
      maxAgeMinutes: 15,
      frames: [-5, 2].map((minutes, i) => ({
        valid: new Date(start + minutes * 60000).toISOString(),
        url: 'radar-scan-' + i + '.json',
      })),
    };
    manifest.layers.radar.frames.push(null, {
      valid: new Date(start).toISOString(),
      url: 'https://[',
    });
    await route.fulfill({ json: manifest });
  });
  await page.route('**/weather/radar-scan-*.json', (route) =>
    route.fulfill({
      json: {
        values: Array(320).fill(
          route.request().url().endsWith('0.json') ? 24 : 60,
        ),
      },
    }),
  );
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  await panel.getByLabel('Weather field').selectOption('radar');
  await waitForChart(page);
  await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
  const legend = page.getByLabel('Weather field legend');
  await expect(panel).toContainText('Radar observed');
  await expect(legend).toContainText('Observed radar · dBZ');
  await expect(panel.locator('.conditions > strong')).toHaveText('24.0 dBZ');
  await panel.getByText(/Radar observed/).scrollIntoViewIfNeeded();
  await captureChart(page, 'observed-radar-' + info.project.name);
  await panel.getByLabel('Viewing time').fill('3');
  await expect(panel).toContainText('Radar observations are available at Now');
  await expect(legend).toHaveCount(0);
  await panel.getByRole('button', { name: 'Back to now' }).click();
  await expect(legend).toBeVisible();
  await page.clock.setFixedTime(new Date(start + 2 * 60000));
  await expect(panel.locator('.conditions > strong')).toHaveText('60.0 dBZ');
  await page.clock.setFixedTime(new Date(start + 17 * 60000));
  await expect(panel).toContainText('No recent radar scan');
  await expect(panel.locator('.conditions > strong')).toHaveText('—');
  await expect(legend).toHaveCount(0);
  await panel.getByText('No recent radar scan').scrollIntoViewIfNeeded();
  await captureChart(page, 'expired-radar-' + info.project.name);
});

test('inspect the next twelve hours at a weather point', async ({
  page,
}, info) => {
  const start = Date.parse('2026-12-31T20:00:00Z');
  await page.clock.setFixedTime(new Date(start));
  await page.route('**/weather/manifest.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    manifest.layers.wind.frames = [0, 3, 6, 9, 12, 15].map((hours) => ({
      valid: new Date(start + hours * 3600000).toISOString(),
      url: 'point-' + hours + '.json',
    }));
    await route.fulfill({ json: manifest });
  });
  await page.route('**/weather/point-*.json', (route) => {
    const hour = Number(
      route
        .request()
        .url()
        .match(/point-(\d+)/)![1],
    );
    return hour === 6
      ? route.fulfill({ status: 404 })
      : route.fulfill({ json: { values: Array(320).fill(10 + hour) } });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
  await panel.getByText('Next 12 hours').click();
  const values = panel.getByRole('table').locator('tbody tr td:last-child');
  await expect(values).toHaveText(['13.0', 'Unavailable', '19.0', '22.0']);
  await expect(panel.getByRole('table').locator('time')).toHaveText([
    '31 Dec, 23:00 UTC', '1 Jan, 02:00 UTC', '1 Jan, 05:00 UTC', '1 Jan, 08:00 UTC',
  ]);
  await panel.getByRole('table').scrollIntoViewIfNeeded();
  await captureChart(page, 'point-outlook-' + info.project.name);
  await panel.getByRole('button',{name:'24 h',exact:true}).click();
  await expect(values).toHaveText(['13.0','Unavailable','19.0','22.0','25.0']);
  await panel.getByLabel('Viewing time').fill('15');
  await expect(panel).toContainText('No later frames in this forecast window');
});

test('read wind origin and current direction at a point', async ({
  page,
}, info) => {
  const start = Date.now();
  await page.clock.setFixedTime(new Date(start));
  await page.route('**/weather/manifest.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    delete manifest.layers.temp;
    for (const field of ['wind', 'current']) {
      manifest.layers[field].frames = [0, 3, 6, 9].map((h) => ({
        valid: new Date(start + h * 3600000).toISOString(),
        url: 'vector-' + h + '.json',
      }));
    }
    await route.fulfill({ json: manifest });
  });
  await page.route('**/weather/vector-*.json', (route) => {
    const h = Number(
      route
        .request()
        .url()
        .match(/vector-(\d+)/)![1],
    );
    const values = Array(320).fill(h === 3 ? 0 : 3);
    const north =
      h === 6 ? undefined : Array(320).fill(h === 3 ? 0 : h === 9 ? null : 4);
    return route.fulfill({ json: { values, north } });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  const field = panel.getByLabel('Weather field');
  const time = panel.getByLabel('Viewing time');
  await expect(field.locator('optgroup')).toHaveCount(3);
  await expect(field.locator('option[value="temp"]')).toBeDisabled();
  await expect(field.locator('option[value="temp"]')).toContainText('No feed');
  // The frozen forecast clock makes later simulator fixes appear future-dated.
  await waitForChart(page);
  await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
  const direction = panel.getByText(/^(Wind from|Current toward)/);
  await expect(panel.locator('.conditions > strong')).toHaveText('5.0 kn');
  await expect(direction).toHaveText('Wind from 217° true');
  await direction.scrollIntoViewIfNeeded();
  await captureChart(page, 'wind-direction-' + info.project.name);
  await field.selectOption('current');
  await expect(direction).toHaveText('Current toward 37° true');
  for (const [hour, value] of [
    ['3', '0.0 kn'],
    ['6', '3.0 kn'],
    ['9', 'No coverage'],
  ]) {
    await time.fill(hour);
    await expect(panel.locator('.conditions > strong')).toHaveText(value);
    await expect(direction).toHaveCount(0);
  }
});

test('pair point readings only at matching forecast times and runs', async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const start = Date.now();
  await page.clock.setFixedTime(new Date(start));
  await page.route('**/weather/manifest.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    const model = manifest.layers.wind;
    model.run = new Date(start - 3600000).toISOString();
    manifest.maxAgeMinutes = 360;
    for (const key of ['wind', 'gust', 'wave', 'waveDirection', 'wavePeriod', 'pressure', 'precip']) {
      const hours = key === 'gust' || key === 'pressure' ? [0, 4] : [0, 3];
      manifest.layers[key] = {
        ...model,
        width: 2,
        height: 2,
        run:
          (key === 'waveDirection' || key === 'precip')
            ? new Date(start - 86400000).toISOString()
            : model.run,
        frames: hours.map((h) => ({
          valid: new Date(start + h * 3600000).toISOString(),
          url: 'paired-' + key + '-' + h + '.json',
        })),
      };
    }
    manifest.layers.pressure.maxAgeMinutes = 30;
    await route.fulfill({ json: manifest });
  });
  await page.route('**/weather/paired-*.json', (route) => {
    const values: Record<string, number> = {
      wind: 16, gust: 24, wave: 1.2, wavePeriod: 7,
      waveDirection: 260, pressure: 1014, precip: 0.4,
    };
    const field = new URL(route.request().url()).pathname.split('-')[1];
    const value = values[field];
    return route.fulfill({ json: { values: Array(4).fill(value) } });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await waitForChart(page);
  await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
  const gust = panel.getByText('Gust · 24.0 kn', { exact: true });
  await expect(gust).toBeVisible();
  const pressure = panel.getByText('Pressure · 1014.0 hPa · Stale run', { exact: true });
  await expect(pressure).toBeVisible();
  await expect(panel.getByText('Wave height · 1.2 m', { exact: true })).toBeVisible();
  await expect(panel.getByText('Precipitation · Unavailable', { exact: true })).toBeVisible();
  await pressure.scrollIntoViewIfNeeded();
  await captureChart(page, 'point-weather-' + info.project.name);
  await panel.getByLabel('Pressure isobars').check();
  const contours = panel.getByText('Pressure contours · 1 hPa interval · Stale run');
  await expect(page.getByLabel('Weather field legend')).not.toContainText('Stale run');
  await contours.scrollIntoViewIfNeeded();
  await captureChart(page, 'stale-contours-' + info.project.name);
  await expect(contours).toBeVisible();
  const field = panel.getByLabel('Weather field');
  await field.selectOption('precip');
  const mismatch = panel.getByText('Pressure contours unavailable for this model run');
  await expect(mismatch).toBeVisible();
  await expect(contours).toHaveCount(0);
  await mismatch.scrollIntoViewIfNeeded();
  await captureChart(page, 'pressure-run-' + info.project.name);
  await page.route('**/weather/paired-pressure-*.json', route => route.fulfill({ status: 503 }));
  await field.selectOption('wind');
  const cachedContours = panel.getByText('Pressure contours · 1 hPa interval · Stale run · cached', { exact: true });
  await expect(cachedContours).toBeVisible();
  await expect(panel.getByText('Cached forecast', { exact: true })).toHaveCount(0);
  await cachedContours.scrollIntoViewIfNeeded();
  await captureChart(page, 'cached-contours-' + info.project.name);
  await page.unroute('**/weather/paired-pressure-*.json');
  await panel.getByLabel('Pressure isobars').uncheck();
  await panel.getByLabel('Pressure isobars').check();
  await expect(panel.getByText('Pressure contours · 1 hPa interval · Stale run', { exact: true })).toBeVisible();
  await panel.getByLabel('Viewing time').fill('3');
  await expect(
    panel.getByText('Gust · Unavailable', { exact: true }),
  ).toBeVisible();
  await expect(panel.getByText('Pressure · Unavailable', { exact: true })).toBeVisible();
  await panel.getByLabel('Weather field').selectOption('wave');
  await expect(
    panel.getByText('Wave period · 7.0 s', { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText('Wave direction · Unavailable', { exact: true }),
  ).toBeVisible();
});

test.describe('forecast clock labels', () => {
  test.use({ timezoneId: 'America/New_York' });
  test('keep model issue and frame valid time in UTC when scrubbing', async ({
    page,
  }, info) => {
    const start = Date.parse('2026-12-10T02:00Z');
    await page.clock.setFixedTime(new Date(start));
    await page.route('**/weather/manifest.json', async (route) => {
      const manifest = await (await route.fetch()).json();
      const wind = manifest.layers.wind;
      manifest.maxAgeMinutes = 1440;
      wind.maxAgeMinutes = 360;
      wind.run = '2026-12-09T12:00Z';
      wind.frames = [0, 3].map((h, i) => ({
        ...wind.frames[i],
        valid: new Date(start + h * 3600000).toISOString(),
      }));
      manifest.layers.gust = { ...wind, run: 'unknown' };
      await route.fulfill({ json: manifest });
    });
    await page.goto('/');
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages' }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
    await openForecastDetails(page);
    const panel = page.getByRole('complementary', { name: 'Weather forecast' });
    const legend = page.getByLabel('Weather field legend');
    await expect(panel).toContainText(
      'Model issued · 9 Dec, 12:00 UTC · 14 h old',
    );
    await expect(legend).toContainText('Valid · 10 Dec, 02:00 UTC');
    await panel.getByLabel('Viewing time').fill('3');
    await expect(legend).toContainText('Valid · 10 Dec, 05:00 UTC');
    await expect(legend).toContainText('Issued · 9 Dec, 12:00 UTC · Stale run');
    await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
    const pointAge = panel.getByText('Stale run · issued 9 Dec, 12:00 UTC', { exact: true });
    await expect(pointAge).toBeVisible();
    await expect(panel.locator('summary').filter({ hasText: 'Next 12 hours' })).toContainText('Stale run');
    await pointAge.scrollIntoViewIfNeeded();
    await captureChart(page, 'forecast-times-' + info.project.name);
    await panel.getByLabel('Weather field').selectOption('gust');
    await expect(legend).toContainText('Issue time unknown');
    await expect(panel).toContainText('Model issue time unknown');
    await expect(pointAge).toHaveCount(0);
    await expect(panel.locator('summary').filter({ hasText: 'Next 12 hours' })).toHaveText('Next 12 hours');
  });
});

test('read magnitude scales and a wrapped swell origin on the chart', async ({
  page,
}, info) => {
  await page.route('**/weather/swellDirection/*.json', (route) =>
    route.fulfill({
      json: { values: Array(320).fill(-10) },
    }),
  );
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  const legend = page.getByLabel('Weather field legend');
  const labels = legend.locator('.legend-limits span');
  const ramp = legend.locator('.legend-ramp');
  const field = panel.getByLabel('Weather field');
  await expect(labels).toHaveText(['0', '22.5', '45']);
  const windGradient = await ramp.evaluate(
    (el) => getComputedStyle(el).backgroundImage,
  );
  await field.selectOption('pressure');
  await expect(labels).toHaveText(['980', '1010', '1040']);
  await field.selectOption('precip');
  await expect(labels).toHaveText(['0', '0.1', '0.5', '2', '5', '15']);
  await field.selectOption('swell');
  await expect(panel.locator('.stamp')).toContainText('from 350°');
  await expect(page.locator('.weather-arrows')).toBeVisible();
  await expect(legend).toContainText('swell height · m');
  const gradient = await ramp.evaluate(
    (el) => getComputedStyle(el).backgroundImage,
  );
  expect(gradient).not.toBe(windGradient);
  await captureChart(page, 'bearing-scale-' + info.project.name);
});

test('retain weather field opacity when returning from Chart', async ({ page }, info) => {
  await page.goto('/');
  await showChartControls(page);
  const opacity = page.getByRole('slider', { name: /Overlay opacity/ });
  async function openWeather() {
    await showChartControls(page);
    await page.getByRole('button', { name: 'Pages' }).click();
    await page.getByRole('button', { name: 'Weather', exact: true }).click();
    await openForecastDetails(page);
  }
  await openWeather();
  await opacity.fill('0.35');
  await page.getByRole('button',{name:'Forecast details',exact:true}).click();
  await page.getByRole('button',{name:'Open Chart',exact:true}).click();
  await openWeather();
  await expect(opacity).toHaveValue('0.35');
  await expect(opacity).toHaveAttribute('aria-valuetext', '35%');
  await opacity.scrollIntoViewIfNeeded();
  await captureChart(page, 'weather-opacity-' + info.project.name);
});

test('inspect a chart point while the vessel fix is stale', async ({ page, request }, info) => {
  const self = await (await request.get('/signalk/v1/api/self')).json();
  let pauseFixes = false;
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    const server = socket.connectToServer();
    server.onMessage(raw => {
      if (!pauseFixes || typeof raw !== 'string') return socket.send(raw);
      const frame = JSON.parse(raw);
      if (frame.context === self) {
        for (const update of frame.updates ?? []) {
          if (update.values) update.values = update.values.filter(
            (value: { path: string }) => value.path !== 'navigation.position',
          );
        }
      }
      socket.send(JSON.stringify(frame));
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  const reading = panel.locator('.conditions > strong');
  const missing = panel.getByText('No current GPS fix. Tap the chart to inspect a point.');
  await expect(reading).toHaveText(/^\d+\.\d kn$/);
  pauseFixes = true;
  await expect(missing).toBeVisible({ timeout: 16000 });
  await expect(reading).toHaveText('—');
  await missing.scrollIntoViewIfNeeded();
  await captureChart(page, 'weather-fix-' + info.project.name);
  await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
  await expect(reading).toHaveText(/^\d+\.\d kn$/);
  await panel.getByRole('button', { name: 'Use vessel position' }).click();
  await expect(missing).toBeVisible();
  pauseFixes = false;
  await expect(reading).toHaveText(/^\d+\.\d kn$/);
  await expect(missing).toHaveCount(0);
});

test('inspect simulated air temperature, sea temperature and cloud cover', async ({ page }, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  const field = panel.getByLabel('Weather field');
  const legend = page.getByLabel('Weather field legend');
  await panel.getByLabel('Viewing time').fill('6');
  for (const [key, label, unit, min, max] of [
    ['temp', 'air temperature', '°C', 24, 31],
    ['sst', 'sea temperature', '°C', 27, 29],
    ['cloud', 'cloud cover', '%', 0, 100],
  ] as const) {
    await field.selectOption(key);
    await expect(legend).toContainText(label + ' · ' + unit);
    const reading = panel.locator('.conditions > strong');
    await expect(reading).toHaveText(new RegExp('^[0-9]+[.][0-9] ' + unit + '$'));
    const value = Number.parseFloat(await reading.innerText());
    expect(value).toBeGreaterThanOrEqual(min);
    expect(value).toBeLessThanOrEqual(max);
    await expect(panel.getByLabel('Direction arrows')).toHaveCount(0);
  }
  await field.scrollIntoViewIfNeeded();
  await captureChart(page, 'cloud-cover-' + info.project.name);
});

test('pick a forecast at a visible AIS contact without leaving Weather', async ({
  page,
  request,
}, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*', (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      socket.send(raw);
      if (typeof raw !== 'string') return;
      const frame = JSON.parse(raw);
      if (frame.context !== vessel) return;
      for (const update of frame.updates ?? []) {
        const fix = update.values?.find(
          (entry: { path: string }) => entry.path === 'navigation.position',
        )?.value;
        if (!fix) continue;
        socket.send(
          JSON.stringify({
            context: 'vessels.urn:mrn:imo:mmsi:999000003',
            updates: [
              {
                timestamp: update.timestamp,
                values: [
                  { path: 'name', value: 'Weather test contact' },
                  {
                    path: 'navigation.position',
                    value: {
                      longitude: fix.longitude + 0.004,
                      latitude: fix.latitude,
                    },
                  },
                ],
              },
            ],
          }),
        );
      }
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  const contact = page.locator(
    'button.traffic-marker[aria-label="Inspect Weather test contact"]',
  );
  await expect(contact).toHaveAttribute('inert', '');
  await expect(panel.locator('.conditions > strong')).toHaveText(/kn$/);
  // Place the tap over the displayed target, as a person picking its weather would.
  const point = await contact.boundingBox();
  expect(point).toBeTruthy();
  const x = point!.x + point!.width / 2,
    y = point!.y + point!.height / 2;
  if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(
    panel.getByRole('button', { name: 'Use vessel position' }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Picked weather point' }),
  ).toBeVisible();
  await captureChart(page, 'ais-weather-' + info.project.name);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(contact).not.toHaveAttribute('inert', '');
});

test('full weather chart keeps one timeline through history and forecast', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  await page.getByRole('button', { name: 'Full chart' }).click();
  const axis = page.getByLabel('Viewing time', { exact: true });
  await axis.fill('6');
  await expect(axis).toBeInViewport();
  const layer = page.getByRole('combobox', {name: 'Map layer'});
  await layer.selectOption('swell');
  await expect(layer).toHaveValue('swell');
  await expect(axis).toHaveValue('6');
  await captureChart(page, 'weather-dock-' + info.project.name);
  await axis.fill('-3');
  await expect(layer).toHaveValue('swell');
  await expect(page.getByRole('button',{name:'Open Weather'})).toHaveAttribute('aria-current','page');
  await page.getByRole('button', { name: 'Back to now' }).click();
  await expect(axis).toHaveValue('0');
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await openForecastDetails(page);
  await expect(page.getByRole('combobox', { name: 'Weather field' })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
});
