import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';
import { cellAt, type Layer } from '../src/weather';

test('find forecast grid cells on either longitude convention across the date line', () => {
  const layer: Layer = { bounds: [170, 5, 190, 15], width: 21, height: 11, frames: [] };
  expect(cellAt(layer, [-179, 10])).toBe(cellAt(layer, [181, 10]));
  expect(cellAt(layer, [-179, 10])).toBe(116);
  expect(cellAt(layer, [-169, 10])).toBeNull();
});

test('clear the forecast field over land while retaining its pixels over water', async ({ page }, info) => {
  test.slow();
  await page.addInitScript(() => {
    const image = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      const context = this.getContext('2d');
      if (context?.globalCompositeOperation === 'destination-out' && this.width >= 768) {
        const pixels = context.getImageData(0, 0, this.width, this.height).data;
        let transparent = 0, opaque = 0;
        for (let i = 3; i < pixels.length; i += 64) {
          if (pixels[i] === 0) transparent++;
          if (pixels[i] === 255) opaque++;
        }
        document.documentElement.dataset.weatherLandPixels = String(transparent);
        document.documentElement.dataset.weatherWaterPixels = String(opaque);
      }
      return image.apply(this, args);
    };
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  const html = page.locator('html');
  const pixels = /^[1-9]\d{2,}$/;
  await expect(html).toHaveAttribute('data-weather-land-pixels', pixels, { timeout: 20000 });
  await expect(html).toHaveAttribute('data-weather-water-pixels', pixels);
  await expect(page.locator('.weather-legend')).toBeVisible();
  await captureChart(page, 'weather-coast-mask-' + info.project.name);
});
