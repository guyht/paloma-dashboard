import { test, expect } from '@playwright/test';
import { waitForChart } from './capture';

test.use({ serviceWorkers: 'block' });
test('NOAA lightning offers only actual recent scans, not future or expired times', async ({page}) => {
  const now = Date.now();
  await page.clock.setFixedTime(now);
  const [expired, older, latest, future] = [-245,-68,-14,10].map(n => new Date(now+n*60000).toISOString());
  await page.route('**/weather/observations/manifest.json', r => r.fulfill({json:{lightning:{
    status:'available', id:'noaa-density', cadenceMinutes:15,
    frames:[expired, older, latest, future].map(valid => ({valid})),
  }}}));
  const requested = new Set<string>();
  await page.route('https://nowcoast.noaa.gov/**', r => {
    const time = new URL(r.request().url()).searchParams.get('TIME');
    if (time) requested.add(time);
    return r.abort();
  });
  await page.goto('/');
  await waitForChart(page);
  const button = (name:string) => page.getByRole('button',{name,exact:true});
  await button('Open Weather').click();
  const forecast = page.getByRole('slider',{name:'Viewing time'});
  await forecast.fill('6');
  await button('Choose weather layer').click();
  await page.getByRole('dialog',{name:'Weather layers'}).getByRole('button',{name:'Lightning',exact:true}).click();
  const scan = page.getByRole('slider',{name:'Lightning scan'});
  await expect(scan).toHaveAttribute('max','1');
  await expect(scan).toHaveValue('1');
  await expect.poll(() => requested.has(latest)).toBe(true);
  await scan.fill('0');
  await expect.poll(() => requested.has(older)).toBe(true);
  await expect(page.locator('.observation-caption').filter({hasText:'Some tiles unavailable'})).toBeVisible();
  await button('Forecast').click();
  await expect(forecast).toHaveValue('6');
  await expect(page.locator('.observation-caption').filter({hasText:'NOAA density'})).toHaveCount(0);
  expect([...requested].sort()).toEqual([older,latest]);
});
