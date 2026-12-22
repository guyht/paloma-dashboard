import { expect, type Page } from '@playwright/test';
import { test } from './cache-browser';

test.use({ serviceWorkers: 'block' });

async function openWeather(page: Page) {
  const controls = page.getByRole('button', { name: 'Show controls', exact: true });
  if (await controls.isVisible()) await controls.click();
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
}

test('prime on Chart, scrub both ways without a loading frame, reuse on reload and isolate the next run', async ({ page }) => {
  const start = Date.now();
  await page.clock.setFixedTime(start);
  const frames = Array.from({ length: 9 }, (_, i) => {
    const valid = new Date(start + i * 10800000).toISOString();
    return { valid, url: `wind/wind-${valid.slice(0, 19).replace(/[-:]/g, '')}Z.json` };
  });
  let run = new Date(start - 7200000).toISOString();
  let blocked = false;
  let requests = 0;
  await page.route('**/weather/manifest.json', route => route.fulfill({ json: {
    v: 1, source: 'Local test model', maxAgeMinutes: 60,
    layers: { wind: { run, frames, width: 2, height: 2, bounds: [-81, 8, -78, 11] } },
  } }));
  await page.route('**/weather/wind/*.json', route => {
    requests++;
    if (blocked) return route.fulfill({ status: 503 });
    const i = frames.findIndex(f => route.request().url().endsWith(f.url));
    return route.fulfill({ json: { values: Array(4).fill(10 + i), north: Array(4).fill(0) } });
  });
  await page.goto('/');
  const labels = await page.evaluate(frames => {
    const utc = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
    return frames.map(f => utc.format(new Date(f.valid)) + ' UTC');
  }, frames);
  await expect.poll(() => page.evaluate(async () =>
    (await (await caches.open('paloma-forecast-warm-v1')).keys()).length,
  )).toBe(frames.length);
  expect(requests).toBe(frames.length);
  blocked = true;
  await openWeather(page);
  const legend = page.getByLabel('Weather field legend');
  await expect(legend).toContainText('Stale run');
  await expect(legend).not.toContainText('Cached frame');
  const slider = page.getByRole('slider', { name: 'Viewing time' });
  // Read after Svelte flushes the input, before a timer or fetch can finish.
  for (const i of [1, 2, 3, 8, 4, 2, 0]) {
    const valid = await slider.evaluate(async (input, hour) => {
      (input as HTMLInputElement).value = String(hour);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      return document.querySelector('[aria-label="Weather field legend"]')?.textContent;
    }, i * 3);
    expect(valid).toContain(labels[i]);
  }
  expect(requests).toBe(frames.length);
  await page.getByRole('button', { name: 'Open Chart', exact: true }).click();
  await openWeather(page);
  await expect(legend).toContainText(labels[0]);
  await expect(legend).not.toContainText('Cached frame');
  expect(requests).toBe(frames.length);
  await page.reload();
  await openWeather(page);
  await slider.fill('24');
  await expect(legend).toContainText(labels[8]);
  await expect(legend).toContainText('Cached frame');
  await expect(legend).toContainText('Stale run');
  expect(requests).toBe(frames.length);

  // Same URLs, grid shape and valid times, but a new issue is unavailable.
  run = new Date(start).toISOString();
  await page.reload();
  await expect.poll(() => requests).toBeGreaterThan(frames.length);
  await openWeather(page);
  await expect(page.locator('.stamp')).toContainText('Weather frame unavailable');
  await expect(legend).toHaveCount(0);
});
