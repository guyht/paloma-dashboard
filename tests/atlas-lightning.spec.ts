import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fixedTraffic, waitForChart } from './capture';
import { checkReadout } from './readout';
import { glmFile, interval, liveEnd, windowStarts } from '../src/glm';

test.use({ serviceWorkers: 'block' });
test('Lightning bolts scrub actual flash times, clear gaps and restore live and forecast independently', async ({
  page,
  request,
}, info) => {
  const { default: h5 } = await import('h5wasm/node');
  await h5.ready;
  const file = info.outputPath('flash.nc');
  function frame(start: number, longitude: number) {
    const f = new h5.File(file, 'w');
    const utc = new Date(start).toISOString();
    f.create_attribute('time_coverage_start', utc);
    f.create_attribute('time_coverage_end', new Date(start + interval).toISOString());
    f.create_dataset({ name: 'flash_lat', data: new Float32Array([9.38, 9.38]) });
    f.create_dataset({ name: 'flash_lon', data: new Float32Array([longitude, longitude]) });
    f.create_dataset({ name: 'flash_quality_flag', data: new Int16Array([0, 1]) });
    const t = f.create_dataset({
      name: 'flash_time_offset_of_first_event',
      data: new Int16Array([50000, 50000]),
    });
    t.create_attribute('_Unsigned', 'true');
    t.create_attribute('units', 'seconds since ' + utc.slice(0, -1).replace('T', ' '));
    t.create_attribute('scale_factor', 0.00038);
    t.create_attribute('add_offset', -5);
    f.close();
    return readFileSync(file);
  }
  const now = Date.now();
  await page.clock.setFixedTime(now);
  await fixedTraffic(page, request, -79.94, [], true);
  const end = liveEnd(now),
    past = Math.floor(end / 60000) * 60000 - 10 * 60000;
  const files = new Map<string, Buffer>();
  for (const time of [end, past]) {
    for (const [i, t] of windowStarts(time).entries()) {
      const key = glmFile(t).prefix + '_e20263560500200_c20263560500214.nc';
      files.set(key, frame(t, time === end || i === 0 ? -79.93 : -40));
    }
  }
  let requests = 0;
  await page.route('https://noaa-goes19.s3.amazonaws.com/**', (r) => {
    requests++;
    const url = new URL(r.request().url());
    const headers = { 'access-control-allow-origin': '*' };
    if (url.searchParams.has('prefix')) {
      const body = Array.from(files.keys())
        .map((k) => '<Key>' + k + '</Key>')
        .join('');
      return r.fulfill({ headers, body: '<ListBucketResult>' + body + '</ListBucketResult>' });
    }
    const body = files.get(url.pathname.slice(1));
    return body ? r.fulfill({ headers, body }) : r.abort();
  });
  await page.goto('/');
  await waitForChart(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Open Weather').click();
  const forecast = page.getByRole('slider', { name: 'Viewing time' });
  await forecast.fill('6');
  expect(requests).toBe(0);
  await button('Choose weather layer').click();
  await button('Lightning').click();
  const scan = page.getByRole('slider', { name: 'Lightning scan' });
  const layer = page.locator('canvas[data-visible-flashes]');
  await expect(scan).toHaveValue('120');
  await expect(layer).toHaveAttribute('data-state', 'ready');
  await expect(layer).toHaveAttribute('data-visible-flashes', '9');
  const ink = () =>
    layer.evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d')!;
      return ctx
        .getImageData(0, 0, canvas.width, canvas.height)
        .data.some((c, i) => i % 4 === 3 && c > 0);
    });
  expect(await ink()).toBe(true);
  await scan.fill('110');
  await expect(layer).toHaveAttribute('data-end', String(past));
  await expect(layer).toHaveAttribute('data-state', 'ready');
  await expect(layer).toHaveAttribute('data-visible-flashes', '1');
  await page.setViewportSize({ width: 320, height: 568 });
  await checkReadout(page);
  await scan.fill('109');
  await expect(layer).toHaveAttribute('data-state', 'partial');
  await expect(page.locator('.stamp')).toContainText('Gaps');
  await button('Play lightning').click();
  await expect(scan).toHaveValue('110');
  await button('Pause lightning').click();
  await expect(layer).toHaveAttribute('data-visible-flashes', '1');
  await scan.fill('60');
  await expect(layer).toHaveAttribute('data-state', 'unavailable');
  await expect(layer).toHaveAttribute('data-visible-flashes', '0');
  expect(await ink()).toBe(false);
  const before = requests;
  await button('Live').click();
  await expect(layer).toHaveAttribute('data-visible-flashes', '9');
  expect(requests).toBe(before);
  await button('Forecast').click();
  await expect(forecast).toHaveValue('6');
  await expect(layer).toHaveCount(0);
});
