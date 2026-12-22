import { test, expect } from '@playwright/test';
import { captureChart, showChartControls } from './capture';
import { prettyValue } from '../src/house-sensors';
test('marine energy units', () => {
  expect(prettyValue(3600000, 'J')).toBe('1 kWh');
  expect(prettyValue(7200, 'C')).toBe('2 Ah');
  expect(prettyValue(273.15, 'K')).toBe('0 °C');
  expect(prettyValue(null, 'W')).toBe('—');
});
test('measure the chart, inspect house voltage and persist night display', async ({
  page,
}) => {
  await page.goto('/');
  await showChartControls(page);
  await page
    .getByRole('button', { name: 'Measure distance and bearing' })
    .click();
  await page.locator('.canvas').click({ position: { x: 100, y: 140 } });
  await page.locator('.canvas').click({ position: { x: 180, y: 180 } });
  await expect(page.locator('.measure-result')).toHaveText(/nm · \d+° T/);
  await page.getByRole('button', { name: 'Open Boat' }).click();
  await page.getByRole('button', { name: 'House', exact: true }).click();
  await expect(page.locator('.boat-screen')).toContainText('28.20 V');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Night display' }).click();
  await page.reload();
  await expect(page.locator('main')).toHaveClass(/night/);
});

test('adjust either end of a chart measurement and reset it', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  const toggle = page.getByRole('button', {
    name: 'Measure distance and bearing',
  });
  await toggle.click();
  const canvas = page.locator('canvas.maplibregl-canvas');
  const bounds = (await page.locator('.chart .canvas').boundingBox())!;
  const place = (x: number, y: number) => {
    const position = { x: x * bounds.width, y: y * bounds.height };
    return info.project.use.hasTouch
      ? canvas.tap({ position })
      : canvas.click({ position });
  };
  const result = page.locator('.measure-result [role=status]');
  await place(0.2, 0.7);
  await place(0.7, 0.72);
  await expect(result).toHaveText(/nm · \d+° T/);
  const original = await result.innerText();
  await page.getByRole('button', { name: 'Move start' }).click();
  await expect(result).toHaveText('Tap new start point');
  await place(0.45, 0.7);
  await expect(result).toHaveText(/nm · \d+° T/);
  expect(parseFloat(await result.innerText())).toBeLessThan(
    parseFloat(original),
  );
  await page.getByRole('button', { name: 'Move end' }).click();
  await place(0.2, 0.7);
  await expect(result).toHaveText(/nm · 2[67]\d° T/);
  const beforeDrag=await result.innerText();
  await page.getByRole('button',{name:'Measurement B'}).dragTo(canvas,{targetPosition:{x:bounds.width*.3,y:bounds.height*.58}});
  await expect(result).not.toHaveText(beforeDrag);
  await captureChart(page, 'measure-' + info.project.name);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(result).toHaveText('Tap start point');
  await canvas.focus();
  await canvas.press('Enter');
  await expect(result).toHaveText('Tap end point');
  await canvas.press('Space');
  await expect(result).toHaveText(/0.00 nm/);
  await canvas.press('Escape');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(result).toHaveCount(0);
});

test('keep a short chart measurement steady as the boat moves', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const longitude = -79.95, latitude = 9.38;
  let sendFix!: (latitude: number) => void;
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    sendFix = latitude => socket.send(JSON.stringify({
      context: vessel,
      updates: [{
        timestamp: new Date().toISOString(),
        values: [{ path: 'navigation.position', value: { longitude, latitude } }],
      }],
    }));
    sendFix(latitude);
  });
  await page.goto('/');
  await showChartControls(page);
  const zoom = page.getByRole('button', { name: 'Zoom in', exact: true });
  for (let i = 0; i < 9; i++) await zoom.click({ delay: 300 });
  sendFix(latitude);
  await page.getByRole('button', { name: 'Center on vessel' }).click();
  const toggle = page.getByRole('button', { name: 'Measure distance and bearing' });
  await toggle.click();
  const canvas = page.locator('canvas.maplibregl-canvas');
  const marker = page.getByRole('img', { name: 'Vessel position', exact: true });
  const markerStart = (await marker.boundingBox())!;
  const bounds = (await page.locator('.chart .canvas').boundingBox())!;
  const point = { x: Math.round(bounds.width * .4), y: Math.round(bounds.height * .56) };
  const place = (x: number) => info.project.use.hasTouch
    ? canvas.tap({ position: { ...point, x } })
    : canvas.click({ position: { ...point, x } });
  await place(point.x);
  await expect(page.locator('.measure-result [role=status]')).toHaveText('Tap end point');

  const markerShift = async () => Math.abs((await marker.boundingBox())!.y - markerStart.y);
  sendFix(latitude + 0.0001);
  await expect.poll(markerShift).toBeGreaterThan(8);
  await place(point.x + 12);
  await expect(page.locator('.measure-result [role=status]')).toHaveText(/^(?:<1|[1-9]\d?) m · 090° T$/);
  const start = page.getByRole('button', { name: 'Measurement A' });
  const end = page.getByRole('button', { name: 'Measurement B' });
  const a = (await start.boundingBox())!;
  const b = (await end.boundingBox())!;
  expect(b.x - a.x).toBeGreaterThanOrEqual(44);
  await start.click({ trial: true });
  await end.click({ trial: true });
  await captureChart(page, 'short-range-' + info.project.name);
  await toggle.click();
  await expect.poll(markerShift).toBeLessThan(3);
});
