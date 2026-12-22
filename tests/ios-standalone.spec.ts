import { expect, test } from '@playwright/test';

test('iPhone Home Screen gives the status row clearance without shifting the dock', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const safety = page.locator('.helm-safety');
  const dock = page.locator('.helm-footer');
  await expect(safety).toBeVisible();
  const top = () => safety.evaluate(el => parseFloat(getComputedStyle(el).paddingTop));
  const normal = await top();
  const bottom = await dock.evaluate(el => el.getBoundingClientRect().bottom);
  await page.addInitScript(() => Object.defineProperty(navigator,'standalone',{value:true}));
  await page.reload();
  await expect(safety).toHaveClass(/iosStandalone/);
  expect(await top()).toBe(normal + 16);
  expect(await dock.evaluate(el => el.getBoundingClientRect().bottom)).toBe(bottom);
  await page.setViewportSize({width:844,height:390});
  await expect.poll(top).toBe(normal);
  await page.setViewportSize({width:768,height:1024});
  await expect.poll(top).toBe(normal);
});
