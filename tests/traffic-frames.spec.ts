import { expect, test } from '@playwright/test';
import { showChartControls } from './capture';

test('publish one coherent AIS frame from a burst of position and motion reports', async ({
  page,
  request,
}) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const start = new Date();
  const initial = new Date(start.getTime() + 1000);
  await page.clock.install({ time: start });
  await page.clock.pauseAt(initial);

  let report!: (
    time: number,
    values: { path: string; value: unknown }[],
  ) => void;
  await page.routeWebSocket('**/signalk/v1/stream*', (socket) => {
    socket.send(
      JSON.stringify({
        context: vessel,
        updates: [
          {
            timestamp: initial.toISOString(),
            values: [
              {
                path: 'navigation.position',
                value: { longitude: -79.95, latitude: 9.38 },
              },
              { path: 'navigation.speedOverGround', value: 3 },
              { path: 'navigation.courseOverGroundTrue', value: 0 },
            ],
          },
        ],
      }),
    );
    report = (time, values) =>
      socket.send(
        JSON.stringify({
          context: 'vessels.urn:mrn:imo:mmsi:123456788',
          updates: [{ timestamp: new Date(time).toISOString(), values }],
        }),
      );
  });

  await page.goto('/');
  await showChartControls(page, { clockPaused: true });
  await expect.poll(() => typeof report).toBe('function');
  await page.locator('.traffic-toggle').click();
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  const list = panel.getByRole('group', { name: 'Reported contacts' });
  report(initial.getTime(), [{ path: 'name', value: 'Harbour ferry' }]);
  report(initial.getTime(), [
    {
      path: 'navigation.position',
      value: { longitude: -79.94727, latitude: 9.398 },
    },
  ]);
  report(initial.getTime(), [{ path: 'navigation.speedOverGround', value: 1 }]);
  report(initial.getTime(), [
    { path: 'navigation.courseOverGroundTrue', value: Math.PI },
  ]);
  await expect(list).toContainText('Awaiting vessel reports');
  await page.clock.runFor(1000);
  await list.getByRole('button', { name: /Harbour ferry/ }).click();
  await expect(panel.locator('section [data-assessment]')).toHaveText('Danger');
  const speed = panel
    .getByText('Speed', { exact: true })
    .locator('..')
    .locator('dd');
  await expect(speed).toHaveText('1.9 kn');

  const later = initial.getTime() + 1000;
  report(later, [{ path: 'navigation.speedOverGround', value: 2 }]);
  report(later, [{ path: 'navigation.speedOverGround', value: 3 }]);
  report(later, [{ path: 'navigation.speedOverGround', value: 4 }]);
  await expect(speed).toHaveText('1.9 kn');
  await page.clock.runFor(1000);
  await expect(speed).toHaveText('7.8 kn');
});
