import { drag } from './drag';
import { test, expect } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';
import { formatReading, coordinates, visibleInstrumentGroups, previousHumidityPath } from '../src/telemetry';

test('marine units and position validation', () => {
  expect(formatReading(1852 / 3600, 'kn')).toBe('1.0');
  expect(formatReading(2 * Math.PI, '°T')).toBe('0');
  const humidity = 'environment.outside.relativeHumidity';
  for (const readings of [{ [previousHumidityPath]: 0.7 }, { [previousHumidityPath]: 0.7, [humidity]: 0.8 }]) {
    const climate = visibleInstrumentGroups(readings).find(group => group.title === 'Climate');
    expect(climate?.channels.at(-1)?.[1]).toBe(humidity in readings ? humidity : previousHumidityPath);
  }
  expect(formatReading(1.8, '%')).toBe('—');
  expect(formatReading(-1, '°C')).toBe('—');
  expect(formatReading(null, 'm')).toBe('—');
  expect(coordinates({ latitude: 91, longitude: 0 })).toBeUndefined();
});

test('navigates the connected helm and recovers the live feed', async ({
  page,
  request,
  browserName,
}, info) => {
  test.slow();
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  const received = new Map<string, unknown>();
  const self = await (await request.get('/signalk/v1/api/self')).json();
  let paused = false;
  let tiles = 0;
  page.on('response', (response) => {
    if (response.ok() && response.url().includes('/signalk/chart-tiles/colon/'))
      tiles++;
  });
  let drop: (() => void) | undefined;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const server = route.connectToServer();
    server.onMessage((message) => {
      if (paused) return;
      if (typeof message === 'string') {
        const delta = JSON.parse(message);
        for (const update of delta.context === self
          ? (delta.updates ?? [])
          : []) {
          for (const field of update.values ?? [])
            received.set(field.path, field.value);
        }
      }
      route.send(message);
    });
    drop = () => {
      route.close({ code: 1000 });
      server.close();
    };
  });
  const response = await request.get(
    '/signalk/v1/api/vessels/self/navigation/position',
  );
  expect((await response.json()).$source).toBe('signalk-voyage-simulator');
  await page.goto('/');
  await showChartControls(page);
  const source = page.locator(
    '[data-path="navigation.speedOverGround"] .reading b',
  );
  await expect(source).toHaveText(/^\d+\.\d$/, { timeout: 15000 });
  const chart = await page.locator('.chart').boundingBox(),
    rail = await page.getByRole('complementary').boundingBox();
  expect(chart && rail).toBeTruthy();
  if (page.viewportSize()!.width <= 768)
    expect(rail!.y).toBeGreaterThan(chart!.y);
  else expect(rail!.x).toBeGreaterThan(chart!.x);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(
    page.getByRole('button', { name: 'Chart sources' }),
  ).toContainText('Colón');
  await expect.poll(() => tiles).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Chart sources' }).click();
  await page
    .getByRole('button', { name: 'General coastline', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Chart sources' }),
  ).toContainText('Position plot');
  await page
    .getByRole('button', { name: 'Colón · Coastal overview', exact: true })
    .click();
  await page.getByRole('button', { name: 'Close chart layers' }).click();
  const depth = page.locator(
    '[data-path="environment.depth.belowKeel"] .reading b',
  );
  await expect(depth).toHaveText('8.2');
  await expect(
    page.locator('[data-path="electrical.batteries.house.current"] .source'),
  ).toHaveText('Awaiting source');
  paused = true;
  for (const [path, unit] of [
    ['environment.depth.belowKeel', 'm'],
    ['navigation.speedOverGround', 'kn'],
    ['environment.wind.speedTrue', 'kn'],
  ]) {
    await expect(
      page.locator('[data-path="' + path + '"] .reading b'),
    ).toHaveText(formatReading(received.get(path), unit));
  }
  if (!info.project.use.hasTouch) {
    await expect(depth).toHaveText('—', { timeout: 15000 });
    await expect(
      page.locator('[data-path="environment.depth.belowKeel"] .source'),
    ).toHaveText('Stale');
  }
  paused = false;
  await expect(depth).toHaveText('8.2');
  const vessel = page.locator('.ownship');
  const canvas = page.locator('.maplibregl-canvas');
  const offsetFromCenter = async () => {
    const [boat, map] = await Promise.all([vessel.boundingBox(), page.locator('.chart .canvas').boundingBox()]);
    if (!boat || !map) throw Error('Chart or vessel missing');
    return (boat.x + boat.width / 2) - (map.x + map.width / 2);
  };
  await page.getByRole('button', { name: 'Center on vessel' }).click();
  await expect.poll(async () => Math.abs(await offsetFromCenter())).toBeLessThan(8);
  const start = await canvas.evaluate(element => {
    const box = element.closest('.chart')!.getBoundingClientRect();
    for (const fraction of [0.6, 0.4, 0.7]) {
      const x = box.left + box.width * 0.27;
      const y = box.top + box.height * fraction;
      if (document.elementFromPoint(x, y) === element) return {x, y};
    }
    throw Error('Chart pan gesture has no exposed canvas at its starting points');
  });
  await drag(page, start, {x: start.x + 110, y: start.y}, browserName === 'chromium' && !!info.project.use.hasTouch);
  await expect.poll(offsetFromCenter).toBeGreaterThan(55);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await page.getByRole('button', { name: 'Center on vessel' }).click();
  await expect.poll(async () => Math.abs(await offsetFromCenter())).toBeLessThan(8);
  await page.getByRole('button', { name: 'Full chart' }).click();
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await page.getByRole('button', { name: 'Center on vessel' }).click();
  if (info.project.name.startsWith('phone')) await showChartControls(page);
  else await page.getByRole('button', { name: 'Instruments' }).click();
  await expect(page.getByRole('complementary', { name: 'Instruments' })).toBeVisible();
  await expect(source).toHaveText(/^\d+\.\d$/);
  await captureChart(page, '' + info.project.name);
  expect(drop).toBeDefined();
  drop!();
  const connection = page.locator('header .connection');
  await expect(connection).toHaveText('Signal K · Disconnected');
  await expect(connection).toBeVisible();
  await expect(source).toHaveText('—');
  await expect(source).toHaveText(/^\d+\.\d$/, { timeout: 10000 });
  expect(failures).toEqual([]);
});

test('keeps the coastline available when the chart catalogue is offline', async ({
  page,
}) => {
  await page.route('**/signalk/v2/api/resources/charts', (route) =>
    route.fulfill({ status: 503, body: '' }),
  );
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Chart sources' }).click();
  await expect(page.getByText('Chart catalogue unavailable')).toBeVisible();
  await page
    .getByRole('button', { name: 'General coastline', exact: true })
    .click();
  await waitForChart(page);
  await expect(
    page.getByRole('button', { name: 'Center on vessel' }),
  ).toBeEnabled();
});

test.describe('intercepted reconnect', () => {
test.use({ serviceWorkers: 'block' });
test('reset live readings when Signal K reconnects to another vessel', async ({ page }, info) => {
  let vessel = 'vessels.urn:mrn:imo:mmsi:111111111';
  await page.route('**/signalk/v1/api/self', route => route.fulfill({ json: vessel }));
  let disconnect: () => void;
  let report: (path: string, value: unknown, timestamp?: number) => void;
  await page.routeWebSocket('**/signalk/v1/stream*', route => {
    disconnect = () => route.close();
    report = (path, value, timestamp = Date.now()) => route.send(JSON.stringify({
      context: vessel,
      updates: [{ timestamp: new Date(timestamp).toISOString(), values: [{ path, value }] }],
    }));
    report('navigation.gnss.satellites', 8);
  });
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('Signal K · Connected')).toBeVisible();
  report!('navigation.position', { latitude: 9.365, longitude: -79.915 });
  report!('environment.depth.belowKeel', 8.2);
  const depth = page.locator('[data-path="environment.depth.belowKeel"] .reading b');
  await expect(depth).toHaveText('8.2');
  await expect(page.locator('.depth-minimum')).toHaveText('Min 8.2 m · 30 min');
  await expect(page.getByLabel('Vessel position', { exact: true })).toBeVisible();
  vessel = 'vessels.urn:mrn:imo:mmsi:222222222';
  disconnect!();
  const connection = page.locator('header .connection');
  await expect(connection).toHaveText('Signal K · Disconnected');
  await expect(connection).toBeVisible();
  await expect(connection).toHaveText('Signal K · Connected', {timeout: 15000});
  await expect(page.getByText('GPS FIX', { exact: true }).locator('..')).toContainText('Waiting');
  await expect(page.getByLabel('Last known position', { exact: true })).toHaveCount(0);
  await expect(depth).toHaveText('—');
  await expect(page.locator('.depth-minimum')).toHaveCount(0);
  await captureChart(page, 'reconnected-vessel-' + info.project.name);
  // A new source may have a slightly earlier clock than the previous vessel.
  report!('navigation.position', { latitude: 9.375, longitude: -79.925 }, Date.now() - 5000);
  await expect(page.getByLabel('Vessel position', { exact: true })).toBeVisible();
  await expect(page.locator('footer .coords')).toContainText('9.3750°');
  for (const offset of [-60000, 60000]) {
    report!('navigation.position', { latitude: 10, longitude: -80 }, Date.now() + offset);
  }
  report!('environment.depth.belowKeel', 6.4);
  await expect(depth).toHaveText('6.4');
  await expect(page.locator('footer .coords')).toContainText('9.3750°');
});
});
