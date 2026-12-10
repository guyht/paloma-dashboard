import { test, expect } from '@playwright/test';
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
