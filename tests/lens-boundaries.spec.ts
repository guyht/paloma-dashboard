import { expect, test, type Page } from '@playwright/test';
import { waitForChart } from './capture';

// The offline shell can claim the page before WebKit routes the fixture request.
test.use({ serviceWorkers: 'block' });

async function open(page: Page, minutes: number, gap = false) {
  // Keep the simulator clock near its sensors, but don't cross a minute while loading.
  const now = Date.now();
  const fixed = now % 60000 < 1000 ? now + 1000 : now;
  await page.clock.setFixedTime(new Date(fixed));
  const base = minutes
    ? Math.floor(fixed / 60000) * 60000 - minutes * 60000 + 1
    : fixed - 30000;
  let intercepted = false;
  await page.route('**/weather/manifest.json', async r => {
    intercepted = true;
    const data = await (await r.fetch()).json();
    for (const field of ['wind','gust','wave']) {
      const layer = data.layers[field];
      layer.run = new Date(base).toISOString();
      layer.frames.forEach((frame: {valid:string}, i:number) => {
        frame.valid = new Date(base + i*10800000).toISOString();
      });
      if (gap) layer.frames.splice(2, 1);
    }
    await r.fulfill({json:data});
  });
  await page.goto('/'); await waitForChart(page);
  await page.getByRole('button',{name:'Open Weather'}).click();
  await expect(page.locator('.stamp')).toContainText(/sample .*nm/);
  expect(intercepted, 'simulated forecast must reach the test route').toBe(true);
  const details = page.getByRole('button',{name:'Forecast details'});
  if (await details.isVisible()) await details.click();
  return base;
}

test('chart peek survives an uncached forecast load',async ({page})=>{
  await open(page,0);
  await page.getByRole('button',{name:'Peek at chart'}).click();
  const frame = page.waitForResponse(r=>r.url().includes('/weather/wind/13.json'));
  await page.getByLabel('Viewing time',{exact:true}).fill('39');
  await frame;
  await expect(page.locator('.stamp')).toContainText(/\d+.*kn from/);
  await expect(page.locator('.weather-legend')).toContainText('Forecast hidden');
});

test('missing forecast tick is labelled at requested UTC not a neighbour',async ({page})=>{
  const base=await open(page,0,true);
  const tick = page.locator('.watch-plot > div:last-of-type > span').nth(2);
  await expect(tick).toHaveText(new Date(base+30000+6*3600000).toISOString().slice(11,13));
});

test('departures use exact seconds on the far side of the nearest-frame boundary',async ({page})=>{
  const base = await open(page,90);
  await page.getByRole('button',{name:'Compare six hour windows'}).click();
  await page.getByRole('button',{name:'Select departure +6 h'}).click();
  await expect(page.locator('.lens span[title]').first()).toHaveAttribute('title',new RegExp(new Date(base+9*3600000).toISOString().slice(11,16)));
});
