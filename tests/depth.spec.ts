import { test, expect } from '@playwright/test';
import { depthDetails } from '../src/depth';
import { captureChart, showChartControls } from './capture';
test('only compute scope below 20 m with valid vessel dimensions', () => {
  expect(depthDetails(18, { current: 2, maximum: 3 }, 1)).toEqual({
    depth: 20,
    rode: undefined,
  });
  expect(
    depthDetails(6.4, { maximum: 2 }, 1.2)?.rode?.map((r) => r.metres),
  ).toEqual([39, 48]);
  expect(depthDetails(6.4, { current: null, maximum: 2 }, 1)).toBeUndefined();
  expect(depthDetails(6.4, 2, undefined)?.rode).toBeUndefined();
});
test('display keel clearance and scope from Signal K', async ({
  page,
  request,
}, info) => {
  const context = await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*', (socket) => {
    socket.send(
      JSON.stringify({
        context,
        updates: [
          {
            timestamp: new Date().toISOString(),
            values: [
              { path: 'environment.depth.belowKeel', value: 6.4 },
              { path: 'design.draft', value: { current: 2 } },
              { path: 'design.bowAnchorRollerHeight', value: 1.2 },
            ],
          },
        ],
      }),
    );
  });
  await page.goto('/');
  await showChartControls(page);
  await expect(page.locator('.true-depth')).toHaveText('True 8.4 m');
  await expect(page.locator('.scope')).toContainText('5:1 48 m');
  await expect(page.locator('.readings')).not.toContainText(
    /Wave height|Satellites/,
  );
  await captureChart(page, 'depth-' + info.project.name);
});
