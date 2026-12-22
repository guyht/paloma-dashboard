import { test, expect, type Page } from '@playwright/test';
import { captureScreen, showChartControls } from './capture';
test.use({ serviceWorkers: 'block' });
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
  await showChartControls(page);
}
test('remember the selected raster resource', async ({ page }) => {
  await catalogue(page);
  await expect(page.locator('.chart-source')).toContainText('Navionics');
  await page.getByRole('button', { name: 'Satellite', exact: true }).click();
  await page.reload();
  await showChartControls(page);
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

test('online Esri chart and stable Boat navigation', async ({ page }, info) => {
  await page.route('**/signalk/v2/api/resources/charts', (r) =>
    r.fulfill({
      json: {
        sonar: {
          name: 'Navionics SonarChart',
          url: '/signalk/chart-tiles/colon/{z}/{x}/{y}',
          format: 'png',
        },
        online: {
          name: 'Satellite online',
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          format: 'jpg',
        },
      },
    }),
  );
  let requests = 0;
  await page.route('https://server.arcgisonline.com/**', async (r) => {
    requests++;
    await r.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    });
  });
  await page.goto('/');
  await showChartControls(page);
  const boat = page.getByRole('button', { name: 'Open Boat', exact: true });
  const box = await boat.boundingBox();
  await boat.click();
  await expect(boat).toHaveAttribute('aria-current', 'page');
  expect(await boat.boundingBox()).toEqual(box);
  await page.getByRole('button', { name: 'Open Chart', exact: true }).click();
  await showChartControls(page);
  await captureScreen(page, 'switch-' + info.project.name);
  expect(requests).toBe(0);
  await page.getByRole('button', { name: 'Satellite', exact: true }).click();
  await expect(page.locator('.chart-source')).toContainText('Satellite online');
  await expect.poll(() => requests).toBeGreaterThan(0);
});

test('compare destinations without clearing the origin or losing the boat lock', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page
    .getByRole('button', { name: 'Measure distance and bearing' })
    .click();
  const canvas = page.locator('.maplibregl-canvas');
  const box = (await page.locator('.chart .canvas').boundingBox())!;
  const place = async (x: number) => {
    const position = { x: box.width * x, y: box.height * 0.67 };
    if (info.project.use.hasTouch) await canvas.tap({ position });
    else await canvas.click({ position });
  };
  const bar = page.locator('.measure-result');
  const value = bar.getByRole('status');
  const boat = bar.getByRole('button', { name: 'From boat' });
  await boat.click();
  await expect(value).toHaveText('Tap end point');
  await place(0.21);
  await expect(value).toHaveText(/nm · 2\d\d° T/);
  await place(0.72);
  await expect(value).toHaveText(/nm · 1[0-7]\d° T/);
  await expect(boat).toHaveAttribute('aria-pressed', 'true');
  expect((await bar.boundingBox())!.height).toBeLessThan(95);
  const start = page.getByRole('button', { name: 'Measurement A' });
  await start.click({ trial: true });
  await captureScreen(page, 'measure-boat-' + info.project.name);
  await bar.getByRole('button', { name: 'Move start' }).click();
  await page.keyboard.press('Escape');
  await expect(value).toHaveText(/nm ·/);
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
});

test('inspect AIS in either split pane without duplicating the card', async ({
  page,
}, info) => {
  await catalogue(page);
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  const panes = page.locator('.chart[data-ready=true]');
  await expect(panes).toHaveCount(2);
  const card = page.getByRole('dialog', { name: 'AIS vessel' });
  for (const pane of [panes.first(), panes.last()]) {
    const pin = pane.getByRole('button', { name: 'Inspect Crossing simulator' });
    if (info.project.use.hasTouch) await pin.tap();
    else await pin.click();
    await expect(card).toHaveCount(1);
    await expect(pane.getByRole('dialog', { name: 'AIS vessel' })).toBeVisible();
    await expect(page.locator('.traffic-marker[aria-pressed=true]')).toHaveCount(2);
  }
  await panes.first().getByRole('button', { name: 'Single chart' }).click();
  await expect(panes).toHaveCount(1);
  await expect(card).toHaveCount(0);
});
