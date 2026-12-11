import { expect, test } from '@playwright/test';
import { groupOverlappingTraffic, placeTrafficCluster } from '../src/traffic-chart-clusters';
import { captureChart, waitForChart } from './capture';

test('cluster overlapping screen positions and keep the average center', () => {
  const contacts = [
    { id: 'c', point: { x: 35, y: 14 } },
    { id: 'a', point: { x: 25, y: 20 } },
    { id: 'b', point: { x: 30, y: 26 } },
    { id: 'd', point: { x: 90, y: 140 } },
  ];
  const expected = [{ members: ['a', 'b', 'c'], center: { x: 30, y: 20 } }];
  expect(groupOverlappingTraffic(contacts)).toEqual(expected);
  expect(groupOverlappingTraffic([...contacts].reverse())).toEqual(expected);
});

test('give priority chart symbols and the cluster separate hit areas', () => {
  const vessel = { x: 150, y: 90 };
  const cluster = { x: 135, y: 96 };
  expect(placeTrafficCluster(cluster, [vessel], 300, 200)).toEqual({ x: 95, y: 96 });
});

test('expand overlapping low-priority contacts while keeping danger visible', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const time = new Date();
  await page.clock.setFixedTime(time);
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    const timestamp = time.toISOString();
    function report(context: string, longitude: number, name?: string) {
      socket.send(JSON.stringify({ context, updates: [{ timestamp, values: [
        { path: 'navigation.position', value: { longitude, latitude: 9.38 } },
        { path: 'navigation.speedOverGround', value: 0 },
        { path: 'navigation.courseOverGroundTrue', value: 0 },
        ...(name ? [{ path: 'name', value: name }] : []),
      ] }] }));
    }
    report(vessel, -79.95);
    report('vessels.moored-a', -79.966, 'Moored A');
    report('vessels.moored-b', -79.971, 'Moored B');
    report('vessels.moored-c', -79.976, 'Moored C');
    report('vessels.watch-launch', -79.9512, 'Watch launch');
  });
  await page.goto('/');
  await waitForChart(page);
  const cluster = page.getByRole('button', { name: 'Zoom to 3 AIS contacts', exact: true });
  const marker = page.getByRole('button', { name: 'Inspect Moored A', exact: true });
  await expect(cluster).toBeVisible();
  await expect(marker).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Inspect Watch launch', exact: true })).toHaveAttribute('data-assessment', 'danger');
  await captureChart(page, 'ais-overlapping-contacts-' + info.project.name);
  if (info.project.name === 'desktop') await cluster.press('Enter');
  else await cluster.tap();
  await expect(cluster).toHaveCount(0);
  await expect(marker).toBeVisible();
  if (info.project.name === 'desktop') await expect(marker).toBeFocused();
  await expect(page.getByRole('button', { name: 'Inspect Moored B', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Inspect Moored C', exact: true })).toBeVisible();
  await captureChart(page, 'ais-expanded-contacts-' + info.project.name);
});
