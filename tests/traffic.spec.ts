import { test, expect } from '@playwright/test';
import {
  relativeMotion,
  recent,
  targetsFrom,
  targetState,
} from '../src/traffic';
import { captureChart } from './capture';
test('relative motion, passing targets and stale reports', () => {
  const approach = relativeMotion([0, 0], [0.01, 0], 0, 0, 5, Math.PI * 1.5);
  expect(approach.seconds).toBeCloseTo(222.39, 1);
  expect(approach.cpa).toBeCloseTo(0, 3);
  expect(relativeMotion([0, 0], [0.01, 0], 0, 0, 5, Math.PI / 2).seconds).toBe(
    0,
  );
  expect(relativeMotion([0, 0], [0.01, 0], 2, 0, 2, 0).seconds).toBeUndefined();
  expect(recent(100, 200000)).toBe(false);
  expect(
    targetsFrom(
      {
        v: {
          'navigation.position': {
            value: { latitude: 0, longitude: 0 },
            time: 1,
          },
        },
      },
      2000000,
    ),
  ).toEqual([]);
});
test('inspect a crossing vessel on the live chart', async ({ page }, info) => {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Inspect Crossing simulator' })
    .click();
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  await expect(panel.getByText('CPA', { exact: true })).toBeVisible();
  await expect(panel.locator('dd').first()).toContainText('nm');
  await expect(panel).toContainText('MMSI 999000001');
  await expect(panel).toContainText('Bearing true');
  await expect(panel).toContainText(/Position \d+ s ago/);
  await expect(
    page.getByRole('button', { name: 'Inspect Crossing simulator' }),
  ).toHaveAttribute('data-motion', 'Moving');
  await captureChart(page, 'traffic-' + info.project.name);
  await panel.getByRole('button', { name: 'Instruments' }).click();
  await expect(
    page.getByRole('complementary', { name: 'Instruments' }),
  ).toBeVisible();
});

test('retain AIS identity and distinguish a stop, missing course and stale position', () => {
  const id = 'vessels.urn:mrn:imo:mmsi:123456789';
  const node = (value: unknown) => ({ value, time: 1000 });
  const [vessel] = targetsFrom(
    {
      [id]: {
        'navigation.position': node({ longitude: 0, latitude: 0 }),
        'navigation.speedOverGround': node(0),
        'design.aisShipType': node({ name: 'Sailing' }),
        'communication.callsignVhf': node(' WX12 '),
      },
    },
    2000,
  );
  expect(vessel).toMatchObject({
    mmsi: '123456789',
    callsign: 'WX12',
    shipType: 'Sailing',
  });
  expect(targetState(vessel, 2000)).toBe('Stationary');
  expect(targetState({ ...vessel, speed: 3 }, 2000)).toBe('Motion unknown');
  expect(targetState({ ...vessel, speed: 3, course: 0 }, 2000)).toBe('Moving');
  expect(targetState(vessel, 181000)).toBe('Stale fix');
  expect(relativeMotion([179.99, 0], [-179.99, 0]).bearing).toBeCloseTo(90);
  expect(relativeMotion([0, 0], [0, 0]).bearing).toBeUndefined();
});

test('update a chart contact from stationary to moving and withhold stale approach figures', async ({
  page,
}) => {
  const context = 'vessels.urn:mrn:imo:mmsi:111222333';
  let publish:
    ((offset: number, speed?: number, course?: number) => void) | undefined;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const upstream = route.connectToServer();
    upstream.onMessage((message) => route.send(message));
    publish = (offset, speed, course) =>
      route.send(
        JSON.stringify({
          context,
          updates: [
            {
              timestamp: new Date(Date.now() + offset).toISOString(),
              values: [
                { path: 'name', value: 'Harbour tug' },
                { path: 'design.aisShipType', value: { name: 'Tug' } },
                { path: 'communication.callsignVhf', value: 'TUG1' },
                {
                  path: 'navigation.position',
                  value: { longitude: -79.899, latitude: 9.36 },
                },
                { path: 'navigation.speedOverGround', value: speed ?? null },
                {
                  path: 'navigation.courseOverGroundTrue',
                  value: course ?? null,
                },
              ],
            },
          ],
        }),
      );
  });
  await page.goto('/');
  await expect.poll(() => !!publish).toBe(true);
  publish!(-240000, 3, 1);
  const marker = page.getByRole('button', { name: 'Inspect Harbour tug' });
  await expect(marker).toHaveAttribute('data-motion', 'Stale fix');
  await page.locator('.traffic-toggle').click();
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  await panel.getByRole('button', { name: /Harbour tug/ }).click();
  await expect(panel).toContainText('Tug · TUG1 · MMSI 111222333');
  await expect(
    panel.getByText('CPA', { exact: true }).locator('..').locator('dd'),
  ).toHaveText('—');
  publish!(-2000, 0);
  await expect(marker).toHaveAttribute('data-motion', 'Stationary');
  publish!(-1000, 3);
  await expect(marker).toHaveAttribute('data-motion', 'Motion unknown');
  publish!(0, 3, 1);
  await expect(marker).toHaveAttribute('data-motion', 'Moving');
});
