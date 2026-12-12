import { expect, test } from '@playwright/test';
import { captureChart } from './capture';

test('reach the main helm pages from the phone navigation', async ({
  page,
}, info) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Quick navigation' });
  const chart = nav.getByRole('button', { name: 'Open Chart' });
  if (info.project.use.viewport!.width > 540) {
    if (info.project.use.viewport!.width >= 1001)
      await expect(chart).toBeVisible();
    else await expect(chart).toBeHidden();
    await expect(page.locator('.traffic-toggle')).toBeVisible();
    await captureChart(page, 'navigation-' + info.project.name);
    return;
  }

  await expect(chart).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('button', { name: 'Open Passage' }).tap();
  await expect(
    page.getByRole('complementary', { name: 'Passage planning' }),
  ).toBeVisible();
  await nav.getByRole('button', { name: 'Open Weather' }).tap();
  await page.getByLabel('Viewing time').fill('-2');
  await chart.tap();
  await nav.getByRole('button', { name: 'Open Weather' }).tap();
  await expect(page.getByLabel('Viewing time')).toHaveValue('0');

  await nav.getByRole('button', { name: /Traffic/ }).tap();
  await expect(nav.getByRole('button', { name: /Traffic/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await nav.getByRole('button', { name: 'More', exact: true }).tap();
  await expect(page.locator('.pages button').first()).toBeFocused();
  await page
    .locator('.pages')
    .getByRole('button', { name: 'Tides', exact: true })
    .tap();
  await chart.tap();
  await expect(chart).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: /Traffic/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await captureChart(page, 'navigation-' + info.project.name);
});

test('full chart retains the live essentials without overflowing', async ({
  page,
}, info) => {
  await page.goto('/');
  await expect(page.getByText('Signal K · Connected')).toBeVisible();
  await page.getByRole('button', { name: 'Full chart' }).click();
  const strip = page.getByRole('group', { name: 'Live navigation' });
  await expect(strip).toContainText('Depth');
  await expect(strip.locator('b').first()).not.toHaveText('—');
  await expect(strip.getByRole('img')).toBeVisible();
  expect(
    await page.locator('footer').evaluate((f) => f.scrollWidth - f.clientWidth),
  ).toBeLessThanOrEqual(1);
  if (info.project.name === 'phone')
    expect(
      await page.locator('.quick-pages').evaluate((n) => n.clientHeight),
    ).toBeLessThan(55);
  await captureChart(page, 'full-chart-' + info.project.name);
  await page.getByRole('button', { name: 'Instruments', exact: true }).click();
  await expect(strip).toHaveCount(0);
});
