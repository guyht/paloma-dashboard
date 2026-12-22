import { test, expect } from '@playwright/test';
import { upwindLaylines } from '../src/navigation';
import { captureChart, showChartControls } from './capture';

test('project opposite tack approaches from a windward waypoint', () => {
  const [port, starboard] = upwindLaylines([0, 0], 0, 45, 1852);
  expect(port.end[0]).toBeLessThan(0);
  expect(starboard.end[0]).toBeCloseTo(-port.end[0], 7);
  expect(port.end[1]).toBeCloseTo(-0.01178, 4);
  expect(starboard.end[1]).toBeCloseTo(port.end[1], 7);
  expect(upwindLaylines([0, 0], 0, 90, 1852)).toEqual([]);
  expect(upwindLaylines([0, 0], NaN, 45, 1852)).toEqual([]);
});

test('draw and clear adjustable laylines on the sail chart', async ({
  page,
}, info) => {
  await page.route(
    '**/signalk/v2/api/vessels/self/navigation/course',
    (route) =>
      route.fulfill({
        json: {
          nextPoint: {
            position: { longitude: -79.81, latitude: 9.42 },
            name: 'Test mark',
          },
        },
      }),
  );
  await page.goto('/');
  const chart = page.locator('.chart');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const chooser = page.getByRole('button', { name: 'Chart sources' });
  await chooser.click();
  await page.getByLabel('Upwind laylines').check();
  await page.getByLabel('Target wind angle').fill('38');
  await expect(chart).toHaveAttribute('data-visible-laylines', '2');
  await page.getByRole('button', {name:'Close chart layers'}).click();
  await captureChart(page, 'laylines-' + info.project.name);
  await chooser.click();
  await page.getByLabel('Target wind angle').fill('90');
  await expect(page.getByText('Set an angle between 1° and 89°')).toBeVisible();
  await expect(chart).toHaveAttribute('data-visible-laylines', '0');
});

test('withhold laylines when the wind instrument loses direction', async ({
  page,
}) => {
  let missing = false;
  await page.routeWebSocket('**/signalk/v1/stream*', (ws) => {
    const server = ws.connectToServer();
    server.onMessage((raw) => {
      if (!missing || typeof raw !== 'string') return ws.send(raw);
      const frame = JSON.parse(raw);
      for (const update of frame.updates ?? []) {
        for (const field of update.values ?? []) {
          if (field.path === 'environment.wind.directionTrue')
            field.value = null;
        }
      }
      ws.send(JSON.stringify(frame));
    });
  });
  await page.route(
    '**/signalk/v2/api/vessels/self/navigation/course',
    (route) =>
      route.fulfill({
        json: {
          nextPoint: { position: { longitude: -79.81, latitude: 9.42 } },
        },
      }),
  );
  await page.goto('/');
  const chart = page.locator('.chart');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Chart sources' }).click();
  await page.getByLabel('Upwind laylines').check();
  await expect(chart).toHaveAttribute('data-visible-laylines', '2');
  missing = true;
  await expect(page.getByText('Awaiting true wind direction')).toBeVisible();
  await expect(chart).toHaveAttribute('data-visible-laylines', '0');
  missing = false;
  await expect(chart).toHaveAttribute('data-visible-laylines', '2');
});
