import { expect, test } from '@playwright/test';
import { showChartControls, waitForChart } from './capture';

test('one chart and forecast survive resizing, details and layer changes', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 713 });
  await page.goto('/');
  await waitForChart(page);
  const chart = page.locator('.chart');
  await page.getByRole('button', { name: 'Open Weather' }).click();
  await expect(page.locator('.stamp')).toBeVisible();
  expect((await chart.boundingBox())!.height).toBeGreaterThan(455);
  await expect(page.locator('.stamp')).toContainText(/sample .*nm/i);
  const time = page.getByRole('slider', { name: 'Viewing time' });
  const field = page.getByRole('combobox', { name: /^Weather field/ });
  await time.fill('6');
  await field.selectOption('wave');
  const map = await page.locator('.maplibregl-canvas').elementHandle();
  await page.getByRole('button', {name: 'Forecast details', exact:true}).click();
  await expect(page.getByRole('button',{name:'Stations',exact:true})).toBeInViewport();
  const inspector = page.locator('.time-inspector');
  const halfHeight = (await inspector.boundingBox())!.height;
  await page.getByRole('button',{name:'Expand forecast'}).click();
  expect((await inspector.boundingBox())!.height).toBeGreaterThan(halfHeight + 80);
  await expect(time).toBeInViewport();
  await page.getByRole('button',{name:'Half height'}).click();
  await page.setViewportSize({width:932,height:430});
  const tools = page.getByRole('button', { name:'Timeline options' });
  await tools.click();
  expect((await page.locator('.plan-actions').boundingBox())!.width).toBeGreaterThan(850);
  await expect(page.getByRole('button',{name:'48 h',exact:true})).toBeInViewport();
  await tools.click();
  await page.setViewportSize({width:1440,height:900});
  await expect(page.locator('.time-inspector')).toBeInViewport();
  expect((await chart.boundingBox())!.width).toBeGreaterThan(930);
  for (const [width, height] of [[1024,768],[768,1024],[713,402],[375,636],[402,713]]) {
    await page.setViewportSize({width,height});
    await expect(field).toHaveValue('wave');
    await expect(time).toHaveValue('6');
    expect(await map.evaluate(c => c.isConnected)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.getByRole('button', { name:'Forecast details', exact:true }).click();
  await page.getByRole('button', { name:'Back to now' }).click();
  await expect(time).toHaveValue('0');
});

test('chart keeps instruments docked and a clear pan area with traffic', async ({page, request})=>{
  // Keep the crossing in range even late in the moving simulator's voyage.
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    function report(context: string, latitude: number, speed: number, course: number) {
      socket.send(JSON.stringify({ context, updates: [{ timestamp: new Date().toISOString(), values: [
        { path: 'navigation.position', value: { latitude, longitude: -79.95 } },
        { path: 'navigation.speedOverGround', value: speed },
        { path: 'navigation.courseOverGroundTrue', value: course },
      ] }] }));
    }
    report(vessel, 9.38, 3, 0);
    report('vessels.urn:mrn:imo:mmsi:123456788', 9.398, 1, Math.PI);
  });
  await page.setViewportSize({width:402,height:713});
  await page.goto('/');
  await waitForChart(page);
  await expect(page.getByRole('region',{name:'AIS advisory'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Acknowledge AIS'})).toBeInViewport();
  await showChartControls(page);
  const rail = page.getByRole('complementary',{name:'Instruments'});
  await expect(rail).toBeInViewport();
  expect((await page.locator('.chart').boundingBox())!.height).toBeGreaterThan(400);
  await expect(rail.locator('[data-path="navigation.speedOverGround"]')).toBeInViewport();
  await rail.getByRole('button',{name:'Sensors'}).click();
  await expect(rail.locator('.sensors-open')).toBeVisible();
  await page.getByRole('button', {name: 'Open Weather'}).click();
  await expect(page.locator('.stamp')).toBeVisible();
  await page.setViewportSize({width:568,height:320});
  await expect(page.getByRole('button',{name:'Acknowledge AIS'})).toBeInViewport();
  expect((await page.locator('.chart').boundingBox())!.height).toBeGreaterThan(125);
  await expect(page.getByRole('slider',{name:'Viewing time'})).toBeInViewport();
});

test('boat outlook follows the selected column on the same forecast clock', async ({page})=>{
  // A slow boat connection must not be cancelled by live clock ticks.
  await page.route('**/weather/wind/*.json', async route => {
    await new Promise(resolve => setTimeout(resolve, 1350));
    await route.continue();
  });
  await page.goto('/');
  await page.getByRole('button',{name:'Open Weather'}).click();
  await expect(page.locator('.chart')).toHaveAttribute('data-ready','true',{ timeout:12000 });
  const toggle=page.getByRole('button',{name:'Forecast details',exact:true});
  if (await toggle.isVisible()) await toggle.click();
  const outlook=page.getByRole('group',{name:'Sailing outlook'});
  await expect(outlook).toBeVisible();
  const six=outlook.getByRole('button',{name:'Forecast in 6 hours',exact:true});
  await expect(six.locator('strong').first()).toHaveText(/^\d+/,{timeout:10000});
  await six.click();
  await expect(page.getByLabel('Viewing time')).toHaveValue('6');
  await expect(six).toHaveAttribute('aria-pressed','true');
});
