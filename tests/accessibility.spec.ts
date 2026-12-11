import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';

test('helm controls meet automated WCAG checks in day and night display', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByText('Signal K · Connected')).toBeVisible();
  await waitForChart(page);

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
      await page.getByRole('button', { name: 'Pages' }).click();
      await page.getByRole('button', { name: 'Night display' }).click();
    }
  }
});
