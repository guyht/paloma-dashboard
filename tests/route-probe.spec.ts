import { expect, test } from '@playwright/test';
import { reviewRoute } from './route-picker';
import { waitForChart } from './capture';

test.use({serviceWorkers: 'block'});

test('passage samples preserve the chart until Locate and never write a course', async ({page}) => {
  const writes: string[] = [];
  const t = Date.now();
  await page.clock.setFixedTime(new Date(t));
  await page.route('**/signalk/**', r => {
    if (r.request().method() !== 'GET') { writes.push(r.request().method()); return r.abort(); }
    if (r.request().url().endsWith('/resources/routes')) return r.fulfill({json:{
      test:{name:'Probe',feature:{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[[-79.9,9.36],[-79.5,9.36]]}}},
    }});
    return r.continue();
  });
  const layers = Object.fromEntries(['wind','gust','wave'].map(key => [key, {
    bounds:[-81,8,-79,11],width:2,height:2,run:new Date(t).toISOString(),
    frames:Array.from({length:9},(_,i)=>({valid:new Date(t+i*10800000).toISOString(),url:`${key}/${i}.json`})),
  }]));
  await page.route('**/weather/manifest.json', r=>r.fulfill({json:{v:1,source:'Test forecast',maxAgeMinutes:360,layers}}));
  await page.route('**/weather/{wind,gust,wave}/*.json', r=>{
    const url = new URL(r.request().url()).pathname;
    const v = url.includes('/gust/') ? (url.endsWith('/1.json') ? 26 : 15) : url.includes('/wave/') ? 2 : 11;
    return r.fulfill({json:{values:Array(4).fill(v)}});
  });
  await page.goto('/'); await waitForChart(page); await reviewRoute(page,'test');
  const canvas = page.locator('.chart .canvas');
  const chart = page.getByRole('region',{name:'Vessel position map'});
  const pin = chart.getByRole('img',{name:/Route forecast/});
  const scan = page.getByRole('region',{name:'Along the route'});
  const show = () => page.getByRole('button',{name:'View on chart',exact:true}).click();
  const back = () => page.getByRole('button',{name:'Back to passage',exact:true}).click();
  await show();
  await expect(chart).toHaveAttribute('data-visible-route-points','2');
  await expect(pin).toHaveCount(0);
  await back();
  const camera = await canvas.getAttribute('data-view');
  await scan.getByRole('button',{name:'Scan between waypoints'}).click();
  await expect(canvas).toHaveAttribute('data-view',camera!);
  await show();
  await expect(pin).toHaveAccessibleName(/Route forecast.*Start.*ETA/);
  const x = () => pin.evaluate(el=>el.getBoundingClientRect().x);
  const origin = await x();
  await back();
  const slider = scan.getByRole('slider');
  await slider.fill('1');
  await expect(canvas).toHaveAttribute('data-view',camera!);
  await show();
  await expect(pin).toHaveAccessibleName(/Leg 1 · 50%/);
  await expect.poll(x).toBeGreaterThan(origin+20);
  const mid = await x();
  await back();
  await slider.press('End');
  await show();
  await expect(pin).toHaveAccessibleName(/Arrival/);
  await expect.poll(x).toBeGreaterThan(mid+20);
  await back();
  await scan.getByRole('button',{name:'Find peak gust'}).click();
  await show();
  await expect(pin).toHaveAccessibleName(/Gust.*26\.0 kn/);
  await expect(pin).toHaveCSS('pointer-events','none');
  // The optional graphic badge yields to the chart controls and other vessels.
  await expect(pin).toBeVisible();
  expect(await pin.evaluate(el => el.previousElementSibling?.tagName)).toBe('CANVAS');
  await back();
  await slider.press('Home');
  await expect(scan).not.toContainText('Gust peak');
  await show();
  await expect(pin).toHaveAccessibleName(/Start.*Gust 15\.0 kn/);
  await back();
  await slider.press('ArrowRight');
  await expect(canvas).toHaveAttribute('data-view',camera!);
  await show();
  await expect(pin).toHaveAccessibleName(/Leg 1 · 50%.*Gust 26\.0 kn/);
  await back();
  await scan.getByRole('button',{name:'Inspect departure +12 h'}).click();
  await slider.press('End');
  await scan.getByRole('button',{name:'Locate sample on chart'}).click();
  await expect.poll(async()=>pin.evaluate(el=>{
    const area=el.closest('.chart')!.getBoundingClientRect(), box=el.getBoundingClientRect();
    return Math.hypot(box.x+box.width/2-area.x-area.width/2,box.y+box.height/2-area.y-area.height/2);
  })).toBeLessThan(2);
  await expect(pin).not.toHaveAccessibleName(/26\.0 kn/);
  await back();
  await expect(slider).toHaveValue('2');
  await scan.getByRole('button',{name:'Close route scan'}).click();
  await show();
  await expect(pin).toHaveCount(0);
  await back();
  await scan.getByRole('button',{name:'Scan between waypoints'}).click();
  await show();
  await expect(pin).toHaveCount(1);
  await back();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await expect(pin).toHaveCount(0);
  expect(writes).toEqual([]);
});
