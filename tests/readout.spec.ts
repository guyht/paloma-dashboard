import { test, expect } from '@playwright/test';
import { captureScreen, fixedTraffic, showChartControls } from './capture';
import { checkReadout } from './readout';

test.use({ serviceWorkers: 'block' });

test('weather readings fit alongside controls at sea and in the air', async ({ page, request }, info) => {
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/'); await showChartControls(page);
  const btn = (name: string) => page.getByRole('button', {name, exact: true});
  await btn('Open Weather').click();
  const time = page.getByRole('slider', {name: 'Viewing time'});
  await time.fill('6');
  for (const field of ['Wind', 'Waves', 'Swell', 'Current', 'Pressure', 'Sea temp']) {
    if (field !== 'Wind') {
      await btn('Choose weather layer').click();
      await page.getByRole('dialog', { name: 'Weather layers' }).getByRole('button', {name: field, exact: true}).click();
    }
    const status = page.locator('.stamp [role=status]').first();
    await expect(status).toContainText(field === 'Wind' ? /kn from \d+°/ : field === 'Current' ? /kn toward \d+°/ :
      ['Waves','Swell'].includes(field) ? /m\s*·\s*\d+\.\d s\s*·\s*from \d+°/ : /hPa|°C/);
    await expect(time).toHaveValue('6');
    for (const [width,height] of [[320,568],[390,844],[568,320],[768,1024]]) {
      await page.setViewportSize({width,height});
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await captureScreen(page, `${field}-${width}-${info.project.name}`);
      await checkReadout(page);
      await btn('Acknowledge AIS').click({trial:true});
    }
  }
});
test('retry a failed frame directly on the chart without changing hour', async ({page,request}, info) => {
  await fixedTraffic(page, request, -79.9496, [], true);
  let offline = true;
  await page.route('**/weather/wind/*.json', route => offline ? route.fulfill({status:503}) : route.continue());
  await page.goto('/'); await showChartControls(page);
  await page.getByRole('button', { name: 'Open Weather' }).click();
  const slider = page.getByRole('slider', { name: 'Viewing time' });
  await slider.fill('6');
  const retry = page.locator('.stamp').getByRole('button', { name: 'Retry frame' });
  await expect(retry).toBeVisible();
  await captureScreen(page, 'retry-'+info.project.name);
  offline = false;
  await retry.click();
  await expect(page.locator('.stamp')).toContainText(/kn from \d+°/);
  await expect(slider).toHaveValue('6');
  await checkReadout(page);
});
