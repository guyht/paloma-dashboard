import type { Page } from '@playwright/test';
export async function chooseRoute(page: Page, id: string) {
  await page.getByRole('button', { name: 'Find route' }).click();
  await page.locator('[data-route-id="' + id + '"]').click();
}
export async function reviewRoute(page: Page, id?: string) {
  await page.getByRole('button', { name: 'Open Routes' }).click();
  await page.getByRole('button', { name: 'Find route' }).click();
  await (
    id
      ? page.locator('[data-review="' + id + '"]')
      : page.locator('[data-review]').first()
  ).click();
}
