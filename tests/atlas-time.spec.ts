import { test, expect } from '@playwright/test';
import { waitForChart } from './capture';

test('one Weather chart, picker and UTC clock survive a continuous drag across Now in both directions', async ({ page, hasTouch, browserName }, info) => {
  const historyRequests: string[] = [];
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.pathname.endsWith('/history/values') && url.searchParams.get('paths')?.includes('navigation.position:last')) historyRequests.push(url.href);
  });
  await page.goto('/');
  await waitForChart(page);
  await page.getByRole('button', { name: 'Open Weather' }).click();
  await page.getByRole('button', { name: 'Full chart' }).click();
  const field = page.getByLabel('Map layer', { exact: true });
  await field.selectOption('swell');
  const canvas = page.locator('.maplibregl-canvas');
  const map = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: map.width * 0.45, y: map.height * 0.37 } });
  const pin = page.getByLabel('Move forecast point');
  await expect(pin).toBeVisible();
  await expect(page.locator('.probe-card')).toContainText(/\d+\.\d s · from \d+°/);
  const axis = page.getByRole('slider', { name: 'Viewing time' });
  const handles = await Promise.all([canvas, pin, axis].map(locator => locator.elementHandle()));
  const box = (await axis.boundingBox())!;
  const max = Number(await axis.getAttribute('max'));
  const point = (h: number) => ({ x: box.x + 9 + (box.width - 18) * (24 + h) / (24 + max), y: box.y + box.height / 2 });
  const touch = hasTouch && browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined;
  if (touch) await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0)] });
  else { await page.mouse.move(point(0).x, point(0).y); await page.mouse.down(); }
  for (const hour of [12, -18, 24]) {
    const { x, y } = point(hour);
    if (touch) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    else await page.mouse.move(x, y, { steps: 5 });
    await expect(axis).toHaveValue(String(hour));
    await expect(page.getByRole('button', { name: 'Open Weather' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'Recorded tracks' })).toHaveCount(0);
    await expect(field).toHaveValue('swell');
    await expect(pin).toBeVisible();
    expect(await axis.boundingBox()).toEqual(box);
    for (const handle of handles) expect(await handle!.evaluate(el => el.isConnected)).toBe(true);
    await expect(axis).toHaveAttribute('aria-valuetext', /UTC/);
    if (hour < 0) await page.screenshot({ path: info.outputPath('weather-past.png') });
  }
  if (touch) { await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await touch.detach(); }
  else await page.mouse.up();
  expect(historyRequests).toEqual([]);
  await page.getByRole('button', { name: 'Back to now' }).click();
  await expect(axis).toHaveValue('0');
  await expect(field).toHaveValue('swell');
});
