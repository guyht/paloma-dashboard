import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';

test('drag a forecast probe, switch layers and clear it in full chart', async ({
  page,
  hasTouch,
  browserName,
}, info) => {
  await page.goto('/');
  await waitForChart(page);
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click();
  await click('Pages');
  await click('Weather');
  await click('Full chart');
  await expect(page.getByLabel('Weather field legend')).toBeVisible();
  const axis = page.getByLabel('Viewing time', { exact: true });
  await axis.fill('6');
  const chart = page.locator('.canvas');
  const box = (await chart.boundingBox())!;
  await chart.click({
    position: { x: box.width * 0.45, y: box.height * 0.37 },
  });
  const target = page.getByLabel('Move forecast point');
  const reading = page.locator('.weather-point-reading');
  await expect(reading).toContainText('kn');
  const a = (await target.boundingBox())!;
  const x = a.x + 22,
    y = a.y + 22;
  if (hasTouch && browserName === 'chromium') {
    const client = await page.context().newCDPSession(page);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + 68, y: y + 30 }],
    });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await client.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 68, y + 30, { steps: 8 });
    await page.mouse.up();
  }
  await expect
    .poll(async () => Math.round((await target.boundingBox())!.x - a.x))
    .toBe(68);
  await target.press('ArrowLeft');
  await expect
    .poll(async () => Math.round((await target.boundingBox())!.x - a.x))
    .toBe(60);
  await captureChart(page, 'probe-' + info.project.name);
  await page.getByLabel('Map layer').selectOption('swell');
  await expect(reading).toHaveText(/ m$/);
  await expect(axis).toHaveValue('6');
  await click('Clear forecast point');
  await expect(target).toHaveCount(0);
  await chart.click({
    position: { x: box.width * 0.45, y: box.height * 0.35 },
  });
  await expect(target).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(target).toHaveCount(0);
});
