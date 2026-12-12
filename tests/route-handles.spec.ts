import { test, expect } from '@playwright/test';
import { drag } from './drag';
import { captureChart, waitForChart } from './capture';
test('drag route points and legs directly and reopen by flag', async ({
  page,
}, info) => {
  await page.route('**/signalk/v2/api/resources/routes', async (r) => {
    const res = await r.fetch();
    const data = await res.json();
    await r.fulfill({
      json: Object.fromEntries(
        Object.entries(data).filter(
          ([, v]) => (v as { name: string }).name === info.project.name,
        ),
      ),
    });
  });
  await page.goto('/');
  await waitForChart(page);
  await page.getByRole('button', { name: 'Open Routes' }).click();
  const canvas = page.locator('.canvas');
  const box = (await canvas.boundingBox())!;
  for (const x of [0.21, 0.72])
    await canvas.click({
      position: { x: box.width * x, y: box.height * 0.53 },
    });
  const move = async (name: string, dy: number) => {
    const b = (await page
      .getByRole('button', { name, exact: true })
      .boundingBox())!;
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    await drag(
      page,
      { x, y },
      { x: x + 12, y: y + dy },
      !!info.project.use.hasTouch,
    );
  };
  await move('Insert on leg 1', -45);
  await expect(
    page.getByRole('button', { name: 'Route point 3' }),
  ).toBeVisible();
  const leg = page.locator('.route-row').nth(1);
  const before = await leg.textContent();
  await move('Route point 2', 90);
  await expect(leg).not.toHaveText(before!);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(leg).toHaveText(before!);
  await page.getByLabel('Route name', { exact: true }).fill(info.project.name);
  await page.getByRole('button', { name: 'Save route' }).click();
  await expect(page.getByText('Route saved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New route', exact: true }).click();
  await page.getByRole('button', { name: 'Find route' }).click();
  await page
    .getByRole('button', { name: 'Start · ' + info.project.name })
    .click();
  await expect(page.getByLabel('Route name', { exact: true })).toHaveValue(
    info.project.name,
  );
  await captureChart(page, 'route-handles-' + info.project.name);
  await page.getByRole('button', { name: 'Full chart' }).click();
  await expect(
    page.getByRole('button', { name: 'Review passage' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Review passage' }).click();
  await expect(page.locator('[data-review-id]')).toHaveText(info.project.name);
});
