import { expect, type Page } from '@playwright/test';

/** Follow the same disclosure a crew member uses on a narrow screen. */
export async function openForecastDetails(page: Page) {
  const toggle = page.getByRole('button', { name: 'Forecast details', exact: true });
  await expect(page.locator('.stamp')).toBeVisible();
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') {
    await toggle.click();
  }
}

export async function openTimeOptions(page: Page) {
  const toggle = page.getByRole('button', { name: 'Timeline options' });
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') {
    await toggle.click();
  }
}
