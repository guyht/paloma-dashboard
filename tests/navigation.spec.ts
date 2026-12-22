import { expect, test } from '@playwright/test';
import { leg } from '../src/routes.svelte';
import { captureChart, showChartControls } from './capture';
import {
  formatLeg,
  formatPosition,
  projectCourse,
  waypointTravelSeconds,
} from '../src/navigation';

test('marine coordinates include hemispheres and carry rounded minutes', () => {
  expect(formatPosition([-61.1371, 12.5802])).toBe(
    '12° 34.812′ N · 061° 08.226′ W',
  );
  expect(formatPosition([179.999999, -89.999999])).toBe(
    '90° 00.000′ S · 180° 00.000′ E',
  );
  expect(formatPosition([0, 0])).toBe('00° 00.000′ N · 000° 00.000′ E');
});

test('equivalent date-line and polar coordinates have no leg bearing', () => {
  expect(formatLeg(leg([180, 8], [-180, 8]))).toBe('0.00 nm');
  expect(formatLeg(leg([5, -90], [120, -90]))).toBe('0.00 nm');
  expect(formatLeg(leg([179.99, 0], [-179.99, 0]))).toBe('1.20 nm · 090° T');
});

test('retain nonzero range and bearing at close quarters', () => {
  expect(formatLeg({ nm: 5 / 1852, bearing: 90 })).toBe('5 m · 090° T');
  expect(formatLeg({ nm: 0.25 / 1852, bearing: 0 })).toBe('<1 m · 000° T');
  expect(formatLeg({ nm: 0.01, bearing: 120 })).toBe('0.01 nm · 120° T');
});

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
  await showChartControls(page);
  const next = page.getByRole('region', { name: 'Next waypoint' });
  await expect(next).toContainText(/\d+\.\d{2} nm/);
  await expect(next).toContainText(/\d{3}° T/);
  await captureChart(page, 'next-waypoint-' + info.project.name);
  active = false;
  await expect(next).toHaveCount(0, { timeout: 12000 });
});

test('waypoint arrival uses speed toward the mark', () => {
  expect(waypointTravelSeconds(1, 90, 1852 / 3600, Math.PI / 2)).toBeCloseTo(
    3600,
  );
  expect(waypointTravelSeconds(1, 0, 1, Math.PI / 3)).toBeCloseTo(3704);
  for (const heading of [Math.PI, Math.PI / 2, NaN, undefined]) {
    expect(waypointTravelSeconds(1, 0, 1, heading)).toBeUndefined();
  }
});

test('display and withdraw waypoint ETA as the boat turns away', async ({
  page,
}, info) => {
  let heading = 0;
  await page.routeWebSocket('**/signalk/v1/stream*', (ws) => {
    const server = ws.connectToServer();
    server.onMessage((raw) => {
      if (typeof raw !== 'string') return ws.send(raw);
      const frame = JSON.parse(raw);
      for (const update of frame.updates ?? []) {
        for (const field of update.values ?? []) {
          if (field.path === 'navigation.courseOverGroundTrue')
            field.value = heading;
          if (field.path === 'navigation.position')
            field.value = { longitude: -79.9, latitude: 9.35 };
        }
      }
      ws.send(JSON.stringify(frame));
    });
  });
  await page.route(
    '**/signalk/v2/api/vessels/self/navigation/course',
    (route) =>
      route.fulfill({
        json: { nextPoint: { position: { longitude: -79.9, latitude: 9.4 } } },
      }),
  );
  await page.goto('/');
  await showChartControls(page);
  const region = page.getByRole('region', { name: 'Next waypoint' });
  const eta = region.locator('.waypoint-arrival');
  await expect(eta).toBeVisible();
  await expect(eta).toContainText('UTC at current closing speed');
  await captureChart(page, 'waypoint-eta-' + info.project.name);
  heading = Math.PI;
  await expect(eta).toHaveCount(0);
  await expect(region).toContainText('000° T');
});

test('Sail reports the side of the active leg and clears missing cross-track readings', async ({
  page,
}, info) => {
  let metres: number | null = -37.04;
  let rhumb: number | null = 7;
  await page.routeWebSocket('**/signalk/v1/stream*', (ws) => {
    const server = ws.connectToServer();
    server.onMessage((raw) => {
      if (typeof raw !== 'string') return ws.send(raw);
      const frame = JSON.parse(raw);
      for (const update of frame.updates ?? []) {
        if (
          update.values?.some(
            (field: { path: string }) => field.path === 'navigation.position',
          )
        ) {
          update.values.push(
            {
              path: 'navigation.courseGreatCircle.crossTrackError',
              value: metres,
            },
            {
              path: 'navigation.courseRhumbline.crossTrackError',
              value: rhumb,
            },
          );
        }
      }
      ws.send(JSON.stringify(frame));
    });
  });
  await page.route(
    '**/signalk/v2/api/vessels/self/navigation/course',
    (route) =>
      route.fulfill({
        json: { nextPoint: { position: { longitude: -79.9, latitude: 9.4 } } },
      }),
  );
  await page.goto('/');
  await showChartControls(page);
  const panel = page.getByRole('region', { name: 'Next waypoint' });
  await expect(panel).toContainText('0.02 nm to port · Great circle');
  await captureChart(page, 'cross-track-' + info.project.name);
  metres = 0;
  await expect(panel).toContainText('On track');
  metres = null;
  await expect(panel).toContainText('7.0 m to starboard · Rhumb line');
  rhumb = null;
  await expect(panel).not.toContainText('Cross-track error');
});

test('Sail identifies the named destination and remaining distance of a reversed route', async ({
  page,
}, info) => {
  const points = [
    [-79.9, 9.41],
    [-79.9, 9.4],
    [-79.8, 9.38],
  ];
  let index = 1;
  await page.route('**/signalk/v2/api/resources/routes/harbour', (route) =>
    route.fulfill({
      json: {
        name: 'Harbour exit',
        feature: { geometry: { type: 'LineString', coordinates: points } },
      },
    }),
  );
  await page.route(
    '**/signalk/v2/api/vessels/self/navigation/course',
    (route) =>
      route.fulfill({
        json: {
          activeRoute: {
            href: '/resources/routes/harbour',
            pointIndex: index,
            reverse: true,
          },
          nextPoint: {
            name: 'Channel mark',
            position: { longitude: -79.9, latitude: 9.4 },
          },
        },
      }),
  );
  await page.goto('/');
  await showChartControls(page);
  const panel = page.getByRole('region', { name: 'Next waypoint' });
  await expect(
    panel.getByRole('heading', { name: 'Channel mark' }),
  ).toBeVisible();
  await expect(panel).toContainText('Harbour exit · Waypoint 2 of 3');
  await expect(panel).toContainText('nm remaining');
  const readings = await panel.innerText();
  const toMark = Number(readings.match(/([\d.]+) nm/)![1]);
  const toFinish = Number(readings.match(/([\d.]+) nm remaining/)![1]);
  expect(toFinish - toMark).toBeCloseTo(0.6, 1);
  await captureChart(page, 'route-progress-' + info.project.name);
  index = 2;
  await expect(panel).not.toContainText('nm remaining', { timeout: 12000 });
  await expect(panel).not.toContainText('of 3');
  await expect(panel).toContainText('Channel mark');
});

test.describe('intercepted course feed', () => {
  test.use({serviceWorkers: 'block'});
test('chart follows the active waypoint and its reported arrival radius', async ({
  page,
}, info) => {
  let target: {
    name: string;
    position: { longitude: number; latitude: number };
  } | null = {
    name: 'Channel mark',
    position: { longitude: -79.88, latitude: 9.4 },
  };
  let radius = 600;
  await page.route(
    '**/signalk/v2/api/vessels/self/navigation/course',
    (route) =>
      route.fulfill({
        json: { nextPoint: target, arrivalCircle: radius },
      }),
  );
  await page.goto('/');
  await showChartControls(page);
  const flag = page.locator('.active-waypoint-flag');
  await expect(flag).toHaveText('Next · Channel mark · 600 m radius');
  const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
  await zoom.click();
  await zoom.click();
  await expect(flag).toBeInViewport();
  const chart = page.locator('.chart');
  await expect(chart).toHaveAttribute('data-arrival-boundary', 'true');
  await captureChart(page, 'arrival-zone-' + info.project.name);
  target = {
    name: 'Harbour finish',
    position: { longitude: -79.87, latitude: 9.4 },
  };
  radius = 0;
  await expect(flag).toHaveText('Next · Harbour finish', { timeout: 12000 });
  await expect(chart).toHaveAttribute('data-arrival-boundary', 'false');
  target = null;
  await expect(flag).toHaveCount(0, { timeout: 12000 });
});
});
