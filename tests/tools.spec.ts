import { test, expect } from '@playwright/test';
import { captureChart } from './capture';
import { prettyValue } from '../src/systems';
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
  await expect(page.locator('.chart')).toHaveAttribute('data-ready', 'true');
  await page
    .getByRole('button', { name: 'Measure distance and bearing' })
    .click();
  await page.locator('.canvas').click({ position: { x: 100, y: 140 } });
  await page.locator('.canvas').click({ position: { x: 180, y: 180 } });
  await expect(page.locator('.measure-result')).toHaveText(/nm · \d+°T/);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  await expect(
    page.getByRole('complementary', { name: 'Energy' }),
  ).toContainText('28.2 V');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Night display' }).click();
  await page.reload();
  await expect(page.locator('main')).toHaveClass(/night/);
});

test('adjust either end of a chart measurement and reset it', async ({
  page,
}, info) => {
  await page.goto('/');
  await expect(page.locator('.chart')).toHaveAttribute('data-ready', 'true');
  const toggle = page.getByRole('button', {
    name: 'Measure distance and bearing',
  });
  await toggle.click();
  const canvas = page.locator('canvas.maplibregl-canvas');
  const bounds = (await canvas.boundingBox())!;
  const place = (x: number, y: number) => {
    const position = { x: x * bounds.width, y: y * bounds.height };
    return info.project.use.hasTouch
      ? canvas.tap({ position })
      : canvas.click({ position });
  };
  const result = page.locator('.measure-result [role=status]');
  await place(0.2, 0.7);
  await place(0.7, 0.72);
  await expect(result).toHaveText(/nm · \d+°T/);
  const original = await result.innerText();
  await page.getByRole('button', { name: 'Move start' }).click();
  await expect(result).toHaveText('Tap new start point');
  await place(0.45, 0.7);
  await expect(result).toHaveText(/nm · \d+°T/);
  expect(parseFloat(await result.innerText())).toBeLessThan(
    parseFloat(original),
  );
  await page.getByRole('button', { name: 'Move end' }).click();
  await place(0.2, 0.7);
  await expect(result).toHaveText(/nm · 2[67]\d°T/);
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
