import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

test('helm controls meet automated WCAG checks in day and night display', async ({ page }, info) => {
  test.slow();
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('Signal K · Connected')).toBeVisible();

  for (const display of ['day', 'night']) {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map(({ id, nodes }) => ({
      rule: id,
      elements: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
    })), display + ' display').toEqual([]);
    await captureChart(page, 'helm-' + display + '-' + info.project.name);
    if (display === 'day') {
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('button', { name: 'Night display' }).click();
    }
  }
});

test('keep the compass and measurement targets apart on a short phone chart', async ({ page }, info) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 660 });
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('Signal K · Connected')).toBeVisible();
  const compass = page.locator('.maplibregl-ctrl-compass');
  const measure = page.getByRole('button', { name: 'Measure distance and bearing' });
  const separate = await compass.evaluate((node, label) => {
    const other = document.querySelector('[aria-label="' + label + '"]');
    if (!other) return false;
    const a = node.getBoundingClientRect(), b = other.getBoundingClientRect();
    return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  }, 'Measure distance and bearing');
  expect(separate).toBe(true);
  await measure.click();
  await expect(measure).toHaveAttribute('aria-pressed', 'true');
  await captureChart(page, 'short-chart-controls-' + info.project.name);
});
