import { expect, test } from '@playwright/test';

/**
 * Visual baselines for the rewrite.
 *
 * These are our own screens as baselines, not a pixel comparison against the
 * Open Design mockups: the mockups carry chart imagery the dev server cannot
 * serve, so a diff against them would fail for the wrong reason. What this
 * catches is drift — a spacing or colour change nobody meant to make.
 *
 * Determinism comes from freezing the data, not from masking the UI: masking
 * whole cards paints them solid magenta and hides exactly the layout the test
 * exists to protect. So Signal K is blocked (every card shows an honest dash)
 * and only the clock is masked.
 *
 * Refresh deliberately with `npx playwright test visual --update-snapshots`
 * and look at the diff before committing it.
 */

const clock = (page: import('@playwright/test').Page) =>
  page.locator('header').getByText(/^\d{1,2}:\d{2}$/);

/** The WebGL canvas is the one surface that does not rasterise identically
 *  between runs; everything around it does. */
const canvas = (page: import('@playwright/test').Page) => page.locator('canvas').first();

/** No Signal K: every instrument renders its honest empty state, identically
 *  on every run. The layout is the thing under test, not the simulator. */
async function frozen(page: import('@playwright/test').Page) {
  await page.route('**/signalk/**', (route) => route.abort());
  await page.goto('./');
}

test.describe('helm baselines', () => {
  test('default chart page, day', async ({ page }) => {
    await frozen(page);
    await page.waitForTimeout(1200); // let the chart settle before the shutter
    await expect(page).toHaveScreenshot('helm-day.png', { animations: 'disabled', mask: [clock(page), canvas(page)] });
  });

  test('night palette', async ({ page }) => {
    await frozen(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Night' }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.waitForTimeout(800);
    await expect(page).toHaveScreenshot('helm-night.png', { animations: 'disabled', mask: [clock(page), canvas(page)] });
  });

  test('settings dialog', async ({ page }) => {
    await frozen(page);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveScreenshot('helm-settings.png', { animations: 'disabled', mask: [clock(page), canvas(page)] });
  });

  test('anchor watch armed', async ({ page }) => {
    // Arming needs a position, so this one runs with Signal K live; the band's
    // numbers change on every fix, so the band is masked here and only here.
    await page.goto('./');
    await page.getByRole('button', { name: 'Drop anchor watch' }).click();
    const band = page.getByRole('region', { name: 'Anchor watch' });
    await expect(band).toContainText(/holding/i);
    await page.waitForTimeout(800);
    await expect(page).toHaveScreenshot('helm-anchor.png', {
      animations: 'disabled',
      mask: [clock(page), band, canvas(page)]
    });
  });
});
