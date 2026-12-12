import { test, expect, type Page } from '@playwright/test';
import { captureScreen, waitForChart } from './capture';
async function catalogue(page: Page) {
  await page.route('**/signalk/v2/api/resources/charts', async (r) => {
    const url = '/signalk/chart-tiles/colon/{z}/{x}/{y}';
    await r.fulfill({
      json: {
        cached: { name: 'Satellite cached', url, format: 'png' },
        son: { name: 'Navionics SonarChart', url, format: 'png' },
        sat: { name: 'Satellite non-cached', url, format: 'png' },
      },
    });
  });
  await page.goto('/');
  await waitForChart(page);
}
test('remember the selected raster resource', async ({ page }) => {
  await catalogue(page);
  await expect(page.locator('.chart-source')).toContainText('Navionics');
  await page.getByRole('button', { name: 'Satellite', exact: true }).click();
  await page.reload();
  await expect(page.locator('.chart-source')).toContainText(
    'Satellite non-cached',
  );
});
test('linked split charts', async ({ page }, info) => {
  await catalogue(page);
  await page.getByRole('button', { name: 'Satellite', exact: true }).click();
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  await expect(page.locator('.chart-source').first()).toContainText(
    'Navionics',
  );
  const panes = page.locator('.canvas');
  await expect(page.locator('.chart-source').last()).toContainText(
    'Satellite non-cached',
  );
  await page
    .getByRole('button', { name: 'Zoom in', exact: true })
    .last()
    .click();
  await expect
    .poll(async () =>
      panes.evaluateAll(
        (els) =>
          !!els[0].getAttribute('data-view') &&
          els[0].getAttribute('data-view') === els[1].getAttribute('data-view'),
      ),
    )
    .toBe(true);
  await page.getByLabel('Chart split').fill('55');
  await expect(page.locator('.chart[data-ready=true]')).toHaveCount(2);
  const before = await panes.first().getAttribute('data-view');
  const box = (await panes.first().boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.55);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.6, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(panes.first()).not.toHaveAttribute('data-view', before!);
  await expect
    .poll(() =>
      panes.evaluateAll(
        (els) =>
          els[0].getAttribute('data-view') === els[1].getAttribute('data-view'),
      ),
    )
    .toBe(true);
  await captureScreen(page, 'comparison-' + info.project.name);
  await page.getByRole('button', { name: 'Single chart' }).first().click();
  await expect(panes).toHaveCount(1);
  await expect(page.locator('.chart-source')).toContainText(
    'Satellite non-cached',
  );
});
