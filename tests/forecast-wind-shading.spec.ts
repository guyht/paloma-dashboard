import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';
test.use({ serviceWorkers: 'block' });

test('keep the underlying chart visible through calm wind shading', async ({ page }, info) => {
  const now = Date.now();
  await page.clock.setFixedTime(now);
  const valid = new Date(now).toISOString();
  const layer = { bounds: [-81, 8, -78, 11], width: 2, height: 2, frames: [{ valid, url: 'calm-wind.json' }] };
  await page.route('**/weather/manifest.json', route =>
    route.fulfill({ json: { v: 1, source: 'Calm wind test', layers: { wind: layer } } }),
  );
  await page.route('**/weather/calm-wind.json', route =>
    route.fulfill({ json: { values: [0, 5, 10, 20] } }),
  );
  await page.addInitScript(() => {
    const put = CanvasRenderingContext2D.prototype.putImageData;
    CanvasRenderingContext2D.prototype.putImageData = function (data: ImageData, ...args: number[]) {
      if (data.width === 2 && data.height === 2) {
        document.documentElement.dataset.windAlphas =
          [3, 7, 11, 15].map(index => data.data[index]).join(',');
      }
      return Reflect.apply(put, this, [data, ...args]);
    };
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-wind-alphas', '0,128,255,255');
  await expect(page.getByLabel('Weather field legend')).toBeVisible();
  await captureChart(page, 'wind-shading-' + info.project.name);
});
