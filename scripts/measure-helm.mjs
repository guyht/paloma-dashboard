import { chromium, expect } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { arch, cpus, platform } from 'node:os';

const [address, directory] = process.argv.slice(2);
if (!address || !directory) throw Error('Usage: node scripts/measure-helm.mjs <dashboard URL> <output directory>');
const url = new URL(address);
if (!['http:', 'https:'].includes(url.protocol)) throw Error('Use the running dashboard URL');
const systemChromium = '/usr/bin/chromium';
const headless = process.env.HELM_PERF_HEADED !== '1';
const browser = await chromium.launch({
  executablePath: process.env.HELM_CHROMIUM ?? (existsSync(systemChromium) ? systemChromium : undefined),
  headless,
  args: headless ? ['--enable-unsafe-swiftshader'] : [],
});

try {
  const viewport = { width: 1024, height: 768 };
  const page = await browser.newPage({ viewport, reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    let drawCalls = 0;
    const methods = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'];
    for (const prototype of [globalThis.WebGLRenderingContext?.prototype, globalThis.WebGL2RenderingContext?.prototype]) {
      if (!prototype) continue;
      for (const method of methods) {
        const draw = prototype[method];
        if (typeof draw !== 'function') continue;
        prototype[method] = function (...args) {
          drawCalls++;
          return draw.apply(this, args);
        };
      }
    }
    const frames = new Map();
    const requestFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => requestFrame(time => {
      const before = drawCalls;
      const start = performance.now();
      callback(time);
      if (drawCalls > before) frames.set(time, (frames.get(time) ?? 0) + performance.now() - start);
    });
    window.helmFrameTimings = frames;
  });
  await page.goto(url.href);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Weather', exact: true }).click();
  await page.getByRole('combobox', { name: 'Weather field', exact: true }).selectOption('wind');
  await page.getByRole('checkbox', { name: 'Pressure isobars · hPa' }).check();
  await expect(page.getByText(/^Pressure contours · 4 hPa interval/)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.weather-legend .legend-ramp')).toBeVisible();
  const box = await page.locator('.canvas').boundingBox();
  if (!box) throw Error('The chart canvas is unavailable');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.evaluate(() => window.helmFrameTimings.clear());
  await page.mouse.down();
  for (let i = 1; i <= 90; i++) {
    await page.mouse.move(x + 80 * Math.sin(i / 8), y + 35 * Math.sin(i / 12));
  }
  await page.mouse.up();
  const samples = await page.evaluate(() => [...window.helmFrameTimings.values()]);
  if (samples.length < 25) throw Error('Too few WebGL chart frames were observed');
  const ordered = [...samples].sort((a, b) => a - b);
  const p95 = ordered[Math.ceil(0.95 * ordered.length) - 1];
  const report = {
    measuredAt: new Date().toISOString(),
    viewport, browser: browser.version(), platform: platform(), arch: arch(), cpu: cpus()[0]?.model, headless,
    scenario: 'Wind field with 4 hPa pressure isobars during a chart pan',
    unit: 'ms of main-thread animation callback work with WebGL draw submission',
    frames: samples.length, median: ordered[Math.floor(ordered.length / 2)], p95,
    max: ordered.at(-1), samples,
  };
  mkdirSync(directory, { recursive: true });
  const filename = resolve(directory, 'chart-frame-work.json');
  writeFileSync(filename, JSON.stringify(report, null, 2) + '\n');
  await page.screenshot({ path: resolve(directory, 'chart-frame-work.png') });
  console.log(samples.length + ' frames, p95 ' + p95.toFixed(2) + ' ms main-thread work');
  console.log(filename);
} finally {
  await browser.close();
}
