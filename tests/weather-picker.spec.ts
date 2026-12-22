import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

test('drag a forecast probe, switch layers and clear it in full chart', async ({
  page,
  hasTouch,
  browserName,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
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

test('missing radar never leaves forecast shading beneath an observation label', async ({
  page,
}, info) => {
  await page.route('https://api.rainviewer.com/**', (r) =>
    r.fulfill({ status: 503 }),
  );
  await page.goto('/');
  await showChartControls(page);
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click();
  await click('Pages');
  await click('Weather');
  const legend = page.getByLabel('Weather field legend');
  await expect(legend).toBeVisible();
  const axis = page.getByLabel('Viewing time', { exact: true });
  await axis.fill('6');
  const chart = page.locator('.canvas');
  const box = (await chart.boundingBox())!;
  await chart.click({ position: { x: box.width * 0.5, y: box.height * 0.4 } });
  const point = page.getByLabel('Move forecast point');
  await expect(point).toBeVisible();
  const details=page.getByRole('button',{name:'Forecast details'});
  if(await details.isVisible()) await details.click();
  await click('Radar');
  await expect(page.getByText('No recent radar available')).toBeVisible();
  await expect(legend).toHaveCount(0);
  await expect(page.getByLabel('Rain reflectivity in dBZ')).toHaveCount(0);
  await expect(point).toHaveCount(0);
  await expect(axis).toHaveCount(0);
  await captureChart(page, 'missing-radar-' + info.project.name);
  await click('Forecast');
  await expect(axis).toHaveValue('6');
  await expect(point).toBeVisible();
  await expect(legend).toBeVisible();
});

test.describe('intercepted swell window', () => {
  test.use({ serviceWorkers: 'block' });
  test('change layer from full chart when the swell forecast runs out', async ({
    page, request,
  }, info) => {
    // Revalidation can continue until teardown. Serve one prepared publication
    // instead of opening a new upstream fetch for each background request.
    const manifest = await (await request.get('/weather/manifest.json')).json();
    manifest.layers.swell.frames = manifest.layers.swell.frames.slice(0, 1);
    await page.route('**/weather/manifest.json', route => route.fulfill({ json: manifest }));
    await page.goto('/');
    await showChartControls(page);
    const click = (name: string) =>
      page.getByRole('button', { name, exact: true }).click();
    async function chooseLayer(name: string) {
      await click('Choose weather layer');
      await page.getByRole('dialog', { name: 'Weather layers' })
        .getByRole('button', { name, exact: true }).click();
    }
    await click('Pages');
    await click('Weather');
    await click('Full chart');
    const axis = page.getByLabel('Viewing time', { exact: true });
    await axis.fill('6');
    const menu = page.getByLabel('Map layer');
    await chooseLayer('Swell');
    await expect(menu).toHaveValue('swell');
    await expect(page.getByLabel('Weather field legend')).toHaveCount(0);
    await expect(page.getByLabel('Weather layer selection')).toContainText(
      'No forecast for this time',
    );
    await captureChart(page, 'layer-gap-' + info.project.name);
    await chooseLayer('Wind');
    await expect(page.getByLabel('Weather field legend')).toBeVisible();
    await expect(menu).toHaveValue('wind');
    await expect(axis).toHaveValue('6');
  });
});
