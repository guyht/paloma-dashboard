import type { Page } from '@playwright/test';
export async function openRoutes(page: Page) {
  await page.getByRole('button', {name: 'More', exact: true}).click();
  await page.getByRole('dialog', {name: 'More'}).getByRole('button', {name: 'Routes', exact: true}).click();
}

export async function chooseRoute(page: Page, id: string) {
  await page.getByRole('button', { name: 'Find route' }).click();
  await page.locator('[data-route-id="' + id + '"]').click();
}
export async function reviewRoute(page: Page, id?: string) {
  // Reviewing a second passage starts inside Routes, not on the chart.
  // Leave review via the route tab; keep an open editor (and its draft) intact.
  if (await page.getByRole('complementary', { name: 'Passage planning' }).isVisible())
    await page.getByRole('button', { name: 'Close Routes', exact: true }).click();
  const controls = page.getByRole('button', { name: 'Show controls', exact: true });
  if (await controls.isVisible()) await controls.click();
  if (!await page.getByRole('button', { name: 'Find route', exact: true }).isVisible())
    await openRoutes(page);
  await page.getByRole('button', { name: 'Find route' }).click();
  await (
    id
      ? page.locator('[data-review="' + id + '"]')
      : page.locator('[data-review]').first()
  ).click();
}
