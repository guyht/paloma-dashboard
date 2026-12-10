import { expect, test } from '@playwright/test';
import { increasingTimeline, tideAt } from '../src/tides';
import { captureChart } from './capture';

test('interpolate metres above datum only within continuous station coverage', () => {
  const point = (minute: number, level: number) => ({
    time: new Date(minute * 60000).toISOString(),
    level,
  });
  const levels = [point(0, -0.4), point(30, 0.2), point(120, 0.9)];
  expect(increasingTimeline(levels)).toBe(true);
  expect(increasingTimeline([levels[0], levels[0]])).toBe(false);
  expect(increasingTimeline([...levels].reverse())).toBe(false);
  expect(tideAt(levels, 15 * 60000)?.height).toBeCloseTo(-0.1);
  expect(tideAt(levels, 15 * 60000)?.rate).toBeCloseTo(1.2);
  for (const minute of [-1, 60, 121])
    expect(tideAt(levels, minute * 60000)).toBeUndefined();
});

test('derive next-low keel clearance and withhold it when the sounder is unavailable', async ({
  page,
}, info) => {
  const station = {
    name: 'Colón test station',
    id: 'bench/colon',
    latitude: 9.36,
    longitude: -79.9,
    attribution: 'Simulated station prediction',
  };
  const now = Date.now();
  const level = (minutes: number, level: number) => ({
    time: new Date(now + minutes * 60000).toISOString(),
    level,
  });
  const timeline = [
    level(-30, 1.5),
    level(30, 2.5),
    level(90, 2.8),
    level(150, 2),
    level(210, 1.1),
    level(270, 0.5),
  ];
  await page.route('https://api.openwaters.io/tides/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const base = { station, datum: 'Chart datum', units: 'meters' };
    return route.fulfill({
      json: path.endsWith('/timeline')
        ? { ...base, timeline }
        : path.endsWith('/extremes')
          ? {
              ...base,
              extremes: [
                { ...timeline[5], low: true },
                { ...timeline[2], high: true },
              ],
            }
          : [station],
    });
  });
  let missing = false;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const server = route.connectToServer();
    server.onMessage((message) => {
      if (!missing || typeof message !== 'string') return route.send(message);
      const delta = JSON.parse(message);
      for (const update of delta.updates ?? [])
        for (const item of update.values ?? [])
          if (item.path === 'environment.depth.belowKeel') item.value = null;
      route.send(JSON.stringify(delta));
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Tides', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Tide predictions' });
  await expect(panel).toContainText('Height now · 2.00 m');
  await expect(panel).toContainText('Rising · 1.00 m/h');
  await expect(panel).toContainText('Estimated at next low · 6.7 m');
  await captureChart(page, 'tides-' + info.project.name);
  missing = true;
  await expect(panel).toContainText('Awaiting sounder');
  await expect(panel).not.toContainText('Estimated at next low');
  await expect(
    panel.getByRole('img', { name: 'Predicted tide heights' }),
  ).toBeVisible();
});

test('bench station serves an ordered tide curve and matching extremes', async ({
  request,
}) => {
  const stations = await (await request.get('/weather/tides/stations')).json();
  expect(stations[0].name).toContain('simulated');
  const path = '/weather/tides/stations/' + stations[0].id;
  const start = Date.UTC(2026, 11, 10);
  const params = {
    start: new Date(start).toISOString(),
    end: new Date(start + 86400000).toISOString(),
    units: 'meters',
  };
  const curve = await (
    await request.get(path + '/timeline', { params })
  ).json();
  const events = await (
    await request.get(path + '/extremes', { params })
  ).json();
  expect(increasingTimeline(curve.timeline)).toBe(true);
  expect(curve.datum).toBe(events.datum);
  expect(events.extremes).toHaveLength(5);
  for (const event of events.extremes)
    expect(tideAt(curve.timeline, Date.parse(event.time))?.height).toBeCloseTo(
      event.level,
    );
  expect(
    (
      await request.get(path + '/timeline', {
        params: { ...params, units: 'feet' },
      })
    ).status(),
  ).toBe(400);
});
