import { expect, test } from '@playwright/test';
import { leg } from '../src/routes.svelte';
import { trafficRangeRadii, trafficRangeRings } from '../src/traffic-range-rings';
import type { Point } from '../src/traffic';
import { captureChart, showChartControls } from './capture';

test('compute nautical-mile circles and close them across the date line', () => {
  const own: Point = [179.99, 12.3];
  const radii = trafficRangeRadii(false);
  const { features } = trafficRangeRings(own, radii);
  expect(radii).toEqual([3, 6, 12]);
  expect(trafficRangeRadii(true)).toEqual([0.1, 0.3]);
  features.forEach((ring, index) => {
    expect(ring.geometry.coordinates.at(-1)).toEqual(ring.geometry.coordinates[0]);
    for (const location of ring.geometry.coordinates)
      expect(leg(own, location as Point).nm).toBeCloseTo(radii[index], 1);
  });
});

test('change chart range rings with traffic mode and clear them when the fix is lost', async ({ page, request }, info) => {
  const own = await (await request.get('/signalk/v1/api/self')).json();
  const time = Date.now();
  await page.clock.setFixedTime(time);
  let report!: (speed: number, valid: boolean) => void;
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    report = (speed, valid) => socket.send(JSON.stringify({
      context: own,
      updates: [{ timestamp: new Date(time).toISOString(), values: [
        { path: 'navigation.position', value: valid ? { longitude: -79.95, latitude: 9.38 } : null },
        { path: 'navigation.speedOverGround', value: speed },
        { path: 'navigation.courseOverGroundTrue', value: 0 },
      ] }],
    }));
    report(3, true);
  });
  await page.goto('/');
  await showChartControls(page);
  const chart = page.getByRole('region', { name: 'Vessel position map' });
  const sources = chart.getByRole('button', { name: /Chart sources$/ });
  await sources.click();
  const toggle = page.getByRole('dialog', {name:'Chart layers'}).getByRole('checkbox', { name: 'AIS range rings' });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await page.getByRole('button', {name:'Close chart layers'}).click();
  await expect(chart.getByText('AIS range rings · 3 / 6 / 12 nm')).toBeVisible();
  await captureChart(page, 'ais-underway-range-rings-' + info.project.name);
  report(0, true);
  await page.clock.setFixedTime(time + 2000);
  await expect(chart.getByText('AIS range rings · 0.1 / 0.3 nm')).toBeVisible();
  report(0, false);
  await expect(chart.getByText(/AIS range rings ·/)).toHaveCount(0);
});
