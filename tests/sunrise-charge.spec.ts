import { expect, test } from '@playwright/test';
import { sunriseCharge } from '../src/sunrise-charge';
import { captureChart, showChartControls } from './capture';

const midnight = Date.parse('2026-03-20T00:00:00Z');
const timestamp = new Date(midnight).toISOString();
const bank = [
  ['capacity.stateOfCharge', 0.8, 'ratio'],
  ['current', -5, 'A'],
  ['capacity.nominalCapacity', 360000, 'C'],
] as const;
test('bound the overnight estimate and reject missing or outdated inputs', () => {
  const sensors = bank.map(([field, value, unit]) => ({
    path: 'electrical.batteries.house.' + field,
    value: Number(value),
    unit: String(unit),
    time: midnight,
    source: 'shunt',
  }));
  const estimate = () => sunriseCharge(sensors, [0, 0], midnight).percent;
  expect(estimate()).toBeCloseTo(50, -1);
  const standard = [
    ...sensors.slice(0, 2),
    {
      ...sensors[2],
      path: 'electrical.batteries.house.capacity.actual',
      unit: 'J',
      value: 8640000,
    },
    {
      ...sensors[1],
      path: 'electrical.batteries.house.voltage',
      unit: 'V',
      value: 24,
    },
  ];
  expect(sunriseCharge(standard, [0, 0], midnight).percent).toEqual(estimate());
  standard[3].time -= 10000;
  expect(sunriseCharge(standard, [0, 0], midnight).percent).toBeUndefined();
  sensors[1].value = -100;
  expect(estimate()).toBe(0);
  sensors[1].value = 100;
  expect(estimate()).toBe(100);
  sensors[1].time -= 10000;
  expect(estimate()).toBeUndefined();
  sensors[1].time = midnight;
  sensors[2].unit = 'Ah';
  expect(estimate()).toBeUndefined();
  expect(sunriseCharge([], undefined, midnight).message).toMatch(/position/);
  expect(sunriseCharge([], [0, 0], midnight + 12 * 3600000).message).toMatch(
    /sunset/,
  );
  expect(
    sunriseCharge([], [0, 88], Date.parse('2026-12-20T00:00:00Z')).message,
  ).toMatch(/No sunrise/);
});

test('read the estimated house charge and net current on Energy', async ({
  page,
}, info) => {
  await page.clock.setFixedTime(new Date(midnight));
  await page.routeWebSocket('**/signalk/v1/stream*', (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      const frame = JSON.parse(raw.toString());
      for (const update of frame.updates ?? []) {
        update.timestamp = timestamp;
        for (const field of update.values ?? [])
          if (field.path === 'navigation.position')
            field.value = { latitude: 0, longitude: 0 };
      }
      socket.send(JSON.stringify(frame));
    });
  });
  await page.route('**/signalk/v1/api/vessels/self', (route) => {
    const leaf = (value: number) => ({ value, timestamp });
    return route.fulfill({
      json: {
        electrical: {
          batteries: {
            house: {
              current: leaf(-5),
              voltage: leaf(24),
              capacity: {
                stateOfCharge: leaf(0.8),
                nominal: leaf(8640000),
              },
            },
          },
        },
      },
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Energy' });
  await expect(panel).toContainText(/\d+% estimated at 06:\d\d UTC/);
  await expect(panel).toContainText('net house current holds at -5.0 A');
  await expect(panel.getByText('2.4 kWh', { exact: true })).toBeVisible();
  await expect(panel.getByText('80 %', { exact: true })).toBeVisible();
  await captureChart(page, 'sunrise-charge-' + info.project.name);
});

test('show provider discharge time only with a fresh discharging shunt', async ({
  page,
}, info) => {
  let current = -2.5,
    age = 0;
  await page.route('**/signalk/v1/api/vessels/self', (route) => {
    const timestamp = new Date(Date.now() - age).toISOString();
    return route.fulfill({
      json: {
        electrical: {
          batteries: {
            house: {
              current: { value: current, timestamp },
              capacity: { timeRemaining: { value: 5700, timestamp } },
            },
          },
        },
      },
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  const card = page
    .getByRole('article')
    .filter({
      has: page.getByRole('heading', { name: 'House bank', exact: true }),
    });
  await expect(card).toContainText('Discharging · -2.5 A');
  await expect(card).toContainText('To discharge limit · 1 h 35 min');
  await captureChart(page, 'house-bank-' + info.project.name);
  current = 4;
  await expect(card).toContainText('Charging · 4 A', { timeout: 12000 });
  await expect(card).not.toContainText('discharge limit');
  current = 0;
  await expect(card).toContainText('Idle · 0 A', { timeout: 12000 });
  age = 60000;
  await expect(card).toContainText('Awaiting live shunt current', {
    timeout: 12000,
  });
});
