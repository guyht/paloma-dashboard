import { expect, test } from '@playwright/test';
import { captureChart } from './capture';
import { projectCourse } from '../src/navigation';

test('six-minute course predictor respects units and crosses the date line', () => {
  const end = projectCourse([179.999, 0], 1852 / 3600, Math.PI / 2, 360)!;
  expect(end[0]).toBeCloseTo(180.000666, 5);
  expect(end[1]).toBeCloseTo(0, 8);
  expect(projectCourse([0, 0], undefined, 0, 360)).toBeUndefined();
  expect(projectCourse([0, 0], 1, undefined, 360)).toBeUndefined();
});

test('refresh active route edits and recover from invalid geometry', async ({
  page,
  request,
}, info) => {
  const position = await (
    await request.get('/signalk/v1/api/vessels/self/navigation/position')
  ).json();
  const { longitude, latitude } = position.value;
  const points = [
    [longitude, latitude],
    [longitude + 0.001, latitude],
    [longitude + 0.002, latitude + 0.001],
  ];
  let geometry = { type: 'LineString', coordinates: points.slice(0, 2) };
  await page.route(
    '**/signalk/v2/api/vessels/self/navigation/course',
    (route) =>
      route.fulfill({
        json: {
          activeRoute: {
            href: '/resources/routes/harbour',
            name: 'Harbour approach',
            pointIndex: 0,
          },
        },
      }),
  );
  await page.route('**/signalk/v2/api/resources/routes/harbour', (route) =>
    route.fulfill({
      json: {
        name: 'Harbour approach',
        feature: { type: 'Feature', properties: {}, geometry },
      },
    }),
  );
  await page.goto('/');
  const chart = page.locator('.chart');
  const visible = (count: number) =>
    expect(chart).toHaveAttribute('data-visible-route-points', String(count), {
      timeout: 15000,
    });
  await visible(2);
  geometry = { type: 'LineString', coordinates: points };
  await visible(3);
  await captureChart(page, 'active-route-refresh-' + info.project.name);
  geometry = { type: 'MultiPoint', coordinates: points };
  await visible(0);
  geometry = { type: 'LineString', coordinates: points.slice(0, 2) };
  await visible(2);
});

test('Sail instruments show distance and true bearing to the active destination', async ({
  page,
}, info) => {
  let active = true;
  await page.route(
    '**/signalk/v2/api/vessels/self/navigation/course',
    (route) =>
      route.fulfill({
        json: active
          ? { nextPoint: { position: { longitude: -79.9, latitude: 9.4 } } }
          : {},
      }),
  );
  await page.goto('/');
  const next = page.getByRole('region', { name: 'Next waypoint' });
  await expect(next).toContainText(/\d+\.\d{2} nm/);
  await expect(next).toContainText(/\d{3}° T/);
  await captureChart(page, 'next-waypoint-' + info.project.name);
  active = false;
  await expect(next).toHaveCount(0, { timeout: 12000 });
});
