import { expect, type Page } from '@playwright/test';
import { test } from './cache-browser';
import { waitForChart } from './capture';

test.use({ serviceWorkers: 'block' });
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const prefix = '/signalk/chart-tiles/fixture/';
async function fixture(page: Page) {
  await page.route('**/signalk/v2/api/resources/charts', (route) =>
    route.fulfill({
      json: {
        fixture: {
          name: 'Fixture sonar',
          format: 'png',
          url: prefix + '{z}/{x}/{y}',
          minzoom: 2,
          maxzoom: 11,
        },
      },
    }),
  );
}
async function controls(page: Page) {
  await waitForChart(page);
  const show = page.getByRole('button', { name: 'Show controls', exact: true });
  if (await show.isVisible()) await show.click();
  await expect(page.locator('.chart-source')).toContainText('Fixture sonar');
}
async function stored(page: Page) {
  return page.evaluate(async () => {
    const cache = await caches.open('paloma-chart-v1');
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
}

test('visible Signal K chart and adjacent zoom are reused after reload', async ({ page }) => {
  const network: string[] = [];
  await fixture(page);
  await page.route('**' + prefix + '**', (route) => {
    network.push(new URL(route.request().url()).pathname);
    return route.fulfill({
      contentType: 'image/png',
      body: png,
      headers: { 'cache-control': 'max-age=900' },
    });
  });
  await page.goto('/');
  await controls(page);
  // Initial camera z9, MapLibre raster tileSize 256 => visible XYZ z10.
  const detail = (path: string) => path.startsWith(prefix + '11/');
  await expect
    .poll(async () => (await stored(page)).filter(detail).length, { timeout: 15000 })
    .toBeGreaterThan(0);
  const previous = await stored(page);
  expect(previous.filter(detail).length).toBeLessThanOrEqual(16);
  expect(previous.every((path) => path.startsWith(prefix))).toBe(true);

  // Disable speculative work on reload so only real MapLibre requests can hit.
  await page.addInitScript(() => {
    const connection = Object.assign(new EventTarget(), { saveData: true });
    Object.defineProperty(navigator, 'connection', { value: connection });
    const match = Cache.prototype.match;
    Cache.prototype.match = async function (input, options) {
      const result = await match.call(this, input, options);
      const path = new URL(input instanceof Request ? input.url : String(input), location.href)
        .pathname;
      const tile = /^\/signalk\/chart-tiles\/fixture\/(\d+)\//.exec(path);
      if (result && tile) document.documentElement.setAttribute('data-hit-' + tile[1], 'yes');
      return result;
    };
  });
  network.length = 0;
  await page.reload();
  await controls(page);
  await expect(page.locator('html')).toHaveAttribute('data-hit-10', 'yes');
  await expect(page.locator('html')).not.toHaveAttribute('data-hit-11', 'yes');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-hit-11', 'yes');
  await expect(page.getByText('Local chart tile unavailable')).toHaveCount(0);
  expect(network.filter((path) => previous.includes(path))).toEqual([]);
});

test('no-store charts remain live, then HTML fails visibly without poisoning storage', async ({
  page,
}) => {
  await fixture(page);
  let invalid = false;
  let received = 0;
  await page.route('**' + prefix + '**', (route) => {
    received++;
    return route.fulfill(
      invalid
        ? { contentType: 'text/html', body: '<html>login</html>' }
        : { contentType: 'image/png', body: png, headers: { 'cache-control': 'no-store' } },
    );
  });
  await page.goto('/');
  await controls(page);
  await expect.poll(() => received).toBeGreaterThan(0);
  const detail = page.waitForResponse((r) => r.url().includes(prefix + '11/') && r.ok());
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await detail;
  expect(await stored(page)).toEqual([]);
  invalid = true;
  await page.reload();
  await controls(page);
  await expect(page.getByText('Local chart tile unavailable')).toBeVisible();
  expect(await stored(page)).toEqual([]);
  await page.getByRole('button', { name: 'Chart sources' }).click();
  await page.getByRole('button', { name: 'General coastline', exact: true }).click();
  await expect(page.locator('.chart-source')).toContainText('Position plot');
});
