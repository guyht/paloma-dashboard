import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { formatReading, coordinates } from '../src/telemetry';

test('marine units and position validation', () => {
  expect(formatReading(1852 / 3600, 'kn')).toBe('1.0');
  expect(formatReading(2 * Math.PI, '°T')).toBe('0');
  expect(formatReading(null, 'm')).toBe('—');
  expect(coordinates({ latitude: 91, longitude: 0 })).toBeUndefined();
});

test('navigates the connected helm and recovers the live feed', async ({
  page,
  request,
}, info) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  let drop: (() => void) | undefined;
  await page.routeWebSocket('**/signalk/v1/stream*', (route) => {
    const server = route.connectToServer();
    drop = () => {
      route.close({ code: 1000 });
      server.close();
    };
  });
  const response = await request.get(
    'http://127.0.0.1:3001/signalk/v1/api/vessels/self/navigation/position',
  );
  expect((await response.json()).$source).toBe('signalk-voyage-simulator');
  await page.goto('/');
  const source = page.locator(
    '[data-path="navigation.speedOverGround"] .reading b',
  );
  await expect(source).toHaveText(/^\d+\.\d$/);
  await expect(page.locator('.chart')).toHaveAttribute('data-ready', 'true', {
    timeout: 25000,
  });
  const chart = await page.locator('.chart').boundingBox(),
    rail = await page.getByRole('complementary').boundingBox();
  expect(chart && rail).toBeTruthy();
  if (info.project.name === 'phone' || info.project.name === 'ipad-portrait')
    expect(rail!.y).toBeGreaterThan(chart!.y);
  else expect(rail!.x).toBeGreaterThan(chart!.x);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('button', { name: 'Full chart' }).click();
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await page.getByRole('button', { name: 'Center on vessel' }).click();
  await page.getByRole('button', { name: 'Instruments' }).click();
  await expect(source).toHaveText(/^\d+\.\d$/);
  await mkdir('evidence/iteration-1', { recursive: true });
  await page.screenshot({
    path: 'evidence/iteration-1/' + info.project.name + '.png',
  });
  expect(drop).toBeDefined();
  drop!();
  await expect(page.getByText('Signal K · Disconnected')).toBeVisible();
  await expect(source).toHaveText('—');
  await expect(source).toHaveText(/^\d+\.\d$/, { timeout: 10000 });
  expect(failures).toEqual([]);
});
