import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

test('the helm dock opens AIS and Boat directly and keeps Routes in More', async ({page}, info) => {
  await page.goto('/');
  await showChartControls(page);
  const nav = page.getByRole('navigation', {name:'Helm'});
  const buttons = nav.getByRole('button');
  await expect(buttons).toHaveText(['Chart','Weather',/^AIS/, 'Boat','More']);
  await buttons.nth(2).click();
  await expect(page.locator('main')).toHaveAttribute('data-screen','Traffic');
  await buttons.nth(3).click();
  await expect(page.locator('.boat-tabs button')).toHaveText(['Underway','House']);
  await expect(page.locator('.boat-tabs button').first()).toHaveAttribute('aria-pressed','true');
  await buttons.last().click();
  const menu = page.getByRole('dialog',{name:'More'});
  await expect(menu.locator('.destinations button')).toHaveText(['Routes','Tides','Waypoints','History','Chart notes','Night display']);
  await captureChart(page, 'navigation-' + info.project.name);
  await menu.getByRole('button',{name:'Routes',exact:true}).click();
  await expect(page.getByRole('complementary', {name:'Route editor'})).toBeVisible();
  await expect(buttons.last()).toHaveAttribute('aria-current','page');
  await buttons.first().click();
  await expect(buttons.first()).toHaveAttribute('aria-current','page');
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
