import { test, expect } from '@playwright/test';
import { captureChart } from './capture';
test('inspect a forecast field, scrub time and return to now', async ({
  page,
}, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Weather forecast' });
  await expect(panel).toContainText('Simulated coastal forecast');
  await expect(panel.getByLabel('Direction arrows')).toBeChecked();
  await panel.getByLabel('Direction arrows').uncheck();
  await panel.getByLabel('Weather field').selectOption('swell');
  await expect(panel.getByLabel('Direction arrows')).toHaveCount(0);
  await panel.getByLabel('Viewing time').fill('5');
  await page.locator('.canvas').click({ position: { x: 170, y: 180 } });
  await expect(panel.locator('strong')).toHaveText(/^\d+\.\d m$/);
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
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Passage planning' });
  await panel.getByLabel('Passage route').selectOption(id);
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
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Passage', exact: true }).click();
  await page.getByLabel('Passage route').selectOption(id);
  await page.getByRole('button', { name: 'Activate route' }).click();
  await expect(page.getByText('Route active', { exact: true })).toBeVisible();
  const result = await (
    await request.get('/signalk/v2/api/vessels/self/navigation/course')
  ).json();
  expect(result.activeRoute.href).toBe('/resources/routes/' + id);
});
