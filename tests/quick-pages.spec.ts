import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

test('reach the main helm pages from the phone navigation', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  const nav = page.getByRole('navigation', { name: 'Quick navigation' });
  const chart = nav.getByRole('button', { name: 'Open Chart' });
  if (info.project.use.viewport!.width > 540) {
      await expect(chart).toBeVisible();
    await expect(page.locator('.traffic-toggle')).toBeVisible();
    await captureChart(page, 'navigation-' + info.project.name);
    return;
  }

  await expect(chart).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('button', { name: 'Open Routes' }).tap();
  await expect(
    page.getByRole('complementary', { name: 'Route editor' }),
  ).toBeVisible();
  await nav.getByRole('button', { name: 'Open Weather' }).tap();
  await page.getByLabel('Viewing time').fill('-2');
  await page.getByRole('button', { name: 'Open Chart', exact: true }).tap();
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Weather', exact: true }).tap();
  await expect(page.getByLabel('Viewing time')).toHaveValue('0');
  await page.getByRole('button', { name: 'Open Chart', exact: true }).tap();
  await showChartControls(page);

  await nav.getByRole('button', { name: /Traffic/ }).tap();
  await expect(nav.getByRole('button', { name: /Traffic/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await nav.getByRole('button', { name: 'More', exact: true }).tap();
  await expect(page.locator('.pages').getByRole('button', { name: 'Traffic', exact: true })).toBeFocused();
  await page
    .locator('.pages')
    .getByRole('button', { name: 'Tides', exact: true })
    .tap();
  await chart.tap();
  await showChartControls(page);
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
  await showChartControls(page);
  await expect(page.getByText('Signal K · Connected')).toBeVisible();
  await page.getByRole('button', { name: 'Full chart' }).click();
  if (info.project.name.startsWith('phone')) {
    const dock = page.locator('.chart-dock');
    await expect(dock).toBeInViewport({ ratio: 1 });
    await expect(dock).toContainText('Below keel');
    await expect(dock.locator('b').first()).toHaveText(/^\d+\.\d\s*kn$/);
    await expect(dock.locator('b').last()).toHaveText(/^\d+\.\d\s*m$/);

    expect(await dock.evaluate((el: Element) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await captureChart(page, 'full-chart-' + info.project.name);
    await showChartControls(page);
    await expect(dock).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Instruments' })).toBeVisible();
    await expect(page.locator('.mobile-rose').getByRole('img', { name: /^Wind from \d+ degrees true$/ })).toBeVisible();
    expect(await page.locator('footer').evaluate((f: Element) => f.scrollWidth - f.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.locator('.quick-pages').evaluate((n: Element) => n.clientHeight)).toBeLessThan(55);
    return;
  }
  const strip = page.getByRole('group', { name: 'Live navigation' });
  await expect(strip).toContainText('Depth');
  await expect(strip.locator('b').first()).not.toHaveText('—');
  await expect(strip.getByRole('img')).toBeVisible();
  expect(
    await page.locator('footer').evaluate((f) => f.scrollWidth - f.clientWidth),
  ).toBeLessThanOrEqual(1);
  await captureChart(page, 'full-chart-' + info.project.name);
  await page.getByRole('button', { name: 'Instruments', exact: true }).click();
  await expect(strip).toHaveCount(0);
});
