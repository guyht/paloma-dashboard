import { depthPath } from '../src/telemetry';
import { test, expect } from '@playwright/test';
import { appendSounding, minimumObservedDepth, type Sounding, appendTrends, recordedDepthMinimum, recordedTrendPaths, trendPath, type Trends } from '../src/instrument-trends';
import { captureChart, showChartControls } from './capture';

const wind = 'environment.wind.speedTrue';
const course = 'navigation.courseOverGroundTrue';

test('bound the instrument window and break the plot across unavailable readings', () => {
  let trends: Trends = {};
  for (let time = 0; time <= 120000; time += 250)
    trends = appendTrends(trends, { [wind]: { time, value: 4 } }, time);
  expect(trends[wind].length).toBeLessThanOrEqual(61);
  expect(
    appendTrends(trends, { [wind]: { time: 119500, value: 10 } }, 120000),
  ).toBe(trends);
  const plot = trendPath(
    wind,
    [0, 1000, 11000, 12000, 13000, 14000, 15000].map((time) => ({
      time,
      value: time === 13000 ? null : 2,
    })),
    15000,
  );
  expect(plot.match(/M/g)).toHaveLength(3);
  expect(plot.match(/L/g)).toHaveLength(3);
  expect(trendPath(wind, trends[wind], 200000)).toBe('');
});

test('live and recorded compass trends cross north in either direction', () => {
  for (const degrees of [[359, 0, 1], [1, 0, 359]]) {
    const points = degrees.map((degree, index) => ({
      time: index * 1000, value: degree * Math.PI / 180,
    }));
    const rows = points.map(({ time, value }) => ({
      time, vessel: 'Paloma', position: [0, 0] as [number, number], readings: { [course]: value },
    }));
    for (const line of [trendPath(course, points, 2000), recordedTrendPaths(rows, 2000)[course]]) {
      const heights = [...line.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map(match => Number(match[1]));
      expect(heights).toEqual(degrees[0] === 359 ? [16, 9, 2] : [2, 9, 16]);
    }
  }
});

test('live depth minimum retains a brief shallow sounding and expires without new samples', () => {
  let rows: Sounding[] = [];
  for (const [time, value] of [[0, 2], [1100, 0], [1150, 8], [2000, 4]]) {
    rows = appendSounding(rows, {time, value}, time);
  }
  rows = appendSounding(rows, {time: 3000, value: null}, 3000);
  // An equal, newer sounding supersedes the old minimum before the next display tick.
  const first = appendSounding([], {time: 1800, value: 4}, 1800);
  const latest = appendSounding(first, {time: 2400, value: 4}, 2400);
  expect(minimumObservedDepth(latest, 2000)).toBe(4);
  expect(minimumObservedDepth(rows, 1801100)).toBe(0);
  expect(minimumObservedDepth(rows, 1801101)).toBe(4);
  expect(minimumObservedDepth(rows, 1802001)).toBeUndefined();
});

test('hourly depth minimum includes zero and excludes future and expired samples', () => {
  const rows = [-1, 0, 1000, 3600001].map((time, index) => ({
    vessel: 'test', time, position: [0, 0] as [number, number],
    readings: { 'environment.depth.belowKeel': [-1, 0, 2, -2][index] },
  }));
  expect(recordedDepthMinimum(rows, 3600000)).toBe(0);
  expect(recordedDepthMinimum(rows, 7200002)).toBeUndefined();
});

test('plot recorded samples up to the fix and leave missing intervals empty', () => {
  const end = 7200000;
  const rows = [-10, 0, 10, 20, 40, 50, 60, 70, 80, 7210].map(seconds => ({
    vessel: 'test',
    time: seconds * 1000,
    position: [0, 0] as [number, number],
    readings: seconds === 60 ? {} as Record<string, number> : { [wind]: 4 },
  }));
  const path = recordedTrendPaths(rows, end)[wind];
  expect(path.match(/M/g)).toHaveLength(3);
  expect(path.match(/L/g)).toHaveLength(4);
  expect(path).toMatch(/^M0\.00 /);
  expect(path).toMatch(/L1\.11 9\.00$/);
});

test('show received instrument trends and remove unavailable readings', async ({
  page,
  request,
}, info) => {
  const self = await (await request.get('/signalk/v1/api/self')).json();
  let publish: ((missing: boolean) => void) | undefined;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const upstream = route.connectToServer();
    upstream.onMessage((message) => {
      if (typeof message !== 'string') {
        route.send(message);
        return;
      }
      const delta = JSON.parse(message);
      if (delta.context === self)
        for (const update of delta.updates ?? [])
          update.values = (update.values ?? []).filter(
            (field: { path: string }) => field.path !== wind && field.path !== course && field.path !== depthPath,
          );
      route.send(JSON.stringify(delta));
    });
    publish = (missing) => {
      const now = Date.now() - 250;
      for (const offset of missing ? [0] : [56, 48, 40, 32, 24, 16, 8, 0])
        route.send(
          JSON.stringify({
            context: self,
            updates: [
              {
                timestamp: new Date(now - offset * 1000).toISOString(),
                values: [
                  {
                    path: depthPath,
                    value: missing ? null : offset === 32 ? 3.5 : 8.2,
                  },
                  {
                    path: depthPath,
                    value: missing ? null : 8.2,
                  },
                  {
                    path: course,
                    value: missing ? null : ((357 + (56 - offset) / 8) % 360) * Math.PI / 180,
                  },
                  {
                    path: wind,
                    value: missing ? null : 7 + Math.cos(offset / 12),
                  },
                ],
              },
            ],
          }),
        );
    };
  });
  await page.goto('/');
  await showChartControls(page);
  await expect.poll(() => !!publish).toBe(true);
  publish!(false);
  const graph = page.getByRole('img', {
    name: 'True wind over the last minute',
  });
  await expect(graph).toBeVisible();
  await expect(graph.locator('path')).toHaveAttribute('d', /L/);
  await expect(
    page.locator('[data-path="navigation.speedOverGround"] .reading b'),
  ).toHaveText(/^\d+\.\d$/);
  await expect(page.getByRole('img', {name: 'Course over ground over the last minute'})).toBeVisible();
  const minimum = page.getByText('Min 3.5 m · 30 min', {exact: true});
  await expect(minimum).toBeVisible();
  await minimum.scrollIntoViewIfNeeded();
  await captureChart(page, 'instrument-trends-' + info.project.name);
  publish!(true);
  await expect(graph).toHaveCount(0);
  await expect(page.locator('[data-path="' + wind + '"] .source')).toHaveText(
    'Unavailable',
  );
});
