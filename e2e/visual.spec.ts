import { expect, test } from '@playwright/test';

/**
 * Visual baselines for the rewrite.
 *
 * These are our own screens as baselines, not a pixel comparison against the
 * Open Design mockups: the mockups carry chart imagery the dev server cannot
 * serve, so a diff against them would fail for the wrong reason. What this
 * catches is drift — a spacing or colour change nobody meant to make.
 *
 * Refresh deliberately with `npx playwright test visual --update-snapshots`
 * and look at the diff before committing it.
 */

test.describe('helm baselines', () => {
  /** Values that change every second are masked: this test is about layout and
   *  colour drift, and a clock that ticks would make every run a failure. */
  const dynamic = (page: import('@playwright/test').Page) => [
    page.locator('header').getByText(/\d{1,2}:\d{2}/),
    page.locator('article'),
    page.getByRole('region', { name: 'Anchor watch' })
  ];

  test('default chart page, day', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('banner')).toContainText(/signal k/i);
    await page.waitForTimeout(1200); // let the chart settle before the shutter
    await expect(page).toHaveScreenshot('helm-day.png', { animations: 'disabled', mask: dynamic(page) });
  });

  test('night palette', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Night' }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.waitForTimeout(800);
    await expect(page).toHaveScreenshot('helm-night.png', { animations: 'disabled', mask: dynamic(page) });
  });

  test('settings dialog', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveScreenshot('helm-settings.png', { animations: 'disabled', mask: dynamic(page) });
  });

  test('anchor watch armed', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Drop anchor watch' }).click();
    await expect(page.getByRole('region', { name: 'Anchor watch' })).toContainText(/holding/i);
    await page.waitForTimeout(800);
    await expect(page).toHaveScreenshot('helm-anchor.png', { animations: 'disabled', mask: dynamic(page) });
  });
});
