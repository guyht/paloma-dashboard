import {test,expect} from '@playwright/test';
import {waitForChart} from './capture';
test.beforeEach(async({page})=>{
  await page.goto('/'); await waitForChart(page);
  await page.getByRole('button',{name:'Open Weather'}).click();
});
test('touch layer picker groups sea states and projects matching directions',async({page})=>{
  const trigger=page.getByRole('button',{name:'Choose weather layer'});
  await expect(trigger).toBeVisible();
  expect((await trigger.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  for(const name of ['Waves','Swell']){
    await trigger.click(); const sheet=page.getByRole('dialog',{name:'Weather layers'});
    await expect(sheet.getByText(/Wave period|Swell direction/)).toHaveCount(0);
    await sheet.getByRole('button',{name,exact:true}).click();
    await expect(page.locator('.stamp')).toContainText(/m\s*·\s*\d+\.\d s\s*·\s*from \d+°/);
    await expect(page.locator('.weather-arrows')).toBeVisible();
  }
});
test('gust colour has matching wind flow and pressure defaults to contours',async({page})=>{
  const field=page.getByLabel('Weather field',{exact:true});
  await field.selectOption('gust'); await expect(page.locator('canvas.wind-flow')).toBeVisible();
  await field.selectOption('pressure'); await expect(page.locator('canvas.wind-flow')).toHaveCount(0);
  await expect(page.getByText(/Pressure contours · 1 hPa/)).toBeAttached();
});
test('weather chart opens lightning live independently of the forecast hour',async({page})=>{
  await page.route('https://noaa-goes19.s3.amazonaws.com/**',r=>r.abort());
  await page.getByLabel('Viewing time').fill('9');
  await page.getByRole('button',{name:'Choose weather layer'}).click();
  await page.getByRole('button',{name:'Lightning'}).click();
  await expect(page.getByLabel('Lightning scan')).toHaveValue('120');
  await expect(page.locator('.stamp')).toContainText('Data unavailable');
  await page.getByRole('button',{name:'Forecast',exact:true}).click();
  await expect(page.getByLabel('Viewing time')).toHaveValue('9');
});
