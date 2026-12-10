import { test, expect } from '@playwright/test';
import { appendTrends, recordedDepthMinimum, recordedTrendPaths, trendPath, type Trends } from '../src/instrument-trends';
import { captureChart } from './capture';

const wind = 'environment.wind.speedTrue';

test('bound the instrument window and break the plot across unavailable readings', () => {
  let trends: Trends = {};
  for (let time = 0; time <= 120000; time += 250)
    trends = appendTrends(trends, { [wind]: { time, value: 4 } }, time);
  expect(trends[wind].length).toBeLessThanOrEqual(61);
  expect(
    appendTrends(trends, { [wind]: { time: 119500, value: 10 } }, 120000),
  ).toBe(trends);
  const plot = trendPath(
    [0, 1000, 11000, 12000, 13000, 14000, 15000].map((time) => ({
      time,
      value: time === 13000 ? null : 2,
    })),
    15000,
  );
  expect(plot.match(/M/g)).toHaveLength(3);
  expect(plot.match(/L/g)).toHaveLength(3);
  expect(trendPath(trends[wind], 200000)).toBe('');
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
            (field: { path: string }) => field.path !== wind,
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
  await captureChart(page, 'instrument-trends-' + info.project.name);
  publish!(true);
  await expect(graph).toHaveCount(0);
  await expect(page.locator('[data-path="' + wind + '"] .source')).toHaveText(
    'Unavailable',
  );
});
