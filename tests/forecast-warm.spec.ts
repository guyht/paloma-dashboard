import { expect, type Page } from '@playwright/test';
import { test } from './cache-browser';

test.use({ serviceWorkers: 'block' });

async function openWeather(page: Page) {
  await page.getByRole('button', { name: 'Open Weather', exact: true }).click();
}

test('prime on Chart, scrub both ways without a loading frame, reuse on reload and isolate the next run', async ({ page }) => {
  const start = Date.now();
  await page.clock.setFixedTime(start);
  const frames = Array.from({ length: 9 }, (_, i) => {
    const valid = new Date(start + i * 10800000).toISOString();
    return { valid, url: `wind/wind-${valid.slice(0, 19).replace(/[-:]/g, '')}Z.json` };
  });
  let run = new Date(start - 7200000).toISOString();
  let blocked = false;
  let requests = 0;
  await page.route('**/weather/manifest.json', route => route.fulfill({ json: {
    v: 1, source: 'Local test model', maxAgeMinutes: 60,
    layers: { wind: { run, frames, width: 2, height: 2, bounds: [-81, 8, -78, 11] } },
  } }));
  await page.route('**/weather/wind/*.json', route => {
    requests++;
    if (blocked) return route.fulfill({ status: 503 });
    const i = frames.findIndex(f => route.request().url().endsWith(f.url));
    return route.fulfill({ json: { values: Array(4).fill(10 + i), north: Array(4).fill(0) } });
  });
  await page.goto('/');
  const labels = await page.evaluate(frames => {
    const utc = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
    return frames.map(f => utc.format(new Date(f.valid)) + ' UTC');
  }, frames);
  await expect.poll(() => page.evaluate(async () =>
    (await (await caches.open('paloma-forecast-warm-v1')).keys()).length,
  )).toBe(frames.length);
  expect(requests).toBe(frames.length);
  blocked = true;
  await openWeather(page);
  const legend = page.getByLabel('Weather field legend');
  await expect(legend).toContainText('Stale run');
  await expect(legend).not.toContainText('Cached frame');
  const slider = page.getByRole('slider', { name: 'Viewing time' });
  // Read after Svelte flushes the input, before a timer or fetch can finish.
  for (const i of [1, 2, 3, 8, 4, 2, 0]) {
    const valid = await slider.evaluate(async (input, hour) => {
      (input as HTMLInputElement).value = String(hour);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      return document.querySelector('[aria-label="Weather field legend"]')?.textContent;
    }, i * 3);
    expect(valid).toContain(labels[i]);
  }
  expect(requests).toBe(frames.length);
  await page.getByRole('button', { name: 'Open Chart', exact: true }).click();
  await openWeather(page);
  await expect(legend).toContainText(labels[0]);
  await expect(legend).not.toContainText('Cached frame');
  expect(requests).toBe(frames.length);
  await page.reload();
  await openWeather(page);
  await slider.fill('24');
  await expect(legend).toContainText(labels[8]);
  await expect(legend).toContainText('Cached frame');
  await expect(legend).toContainText('Stale run');
  expect(requests).toBe(frames.length);

  // Same URLs, grid shape and valid times, but a new issue is unavailable.
  run = new Date(start).toISOString();
  await page.reload();
  await expect.poll(() => requests).toBeGreaterThan(frames.length);
  await openWeather(page);
  await expect(page.locator('.stamp')).toContainText('Weather frame unavailable');
  await expect(legend).toHaveCount(0);
});

test('opening Chart requests the current local model and observations before opening any weather tool',async ({page})=>{
  const requested:string[]=[];
  const now = new Date(Date.now()-10000).toISOString();
  const layer = (name:string)=>({run:now,width:2,height:2,bounds:[-81,8,-78,11],frames:[{valid:now,url:name+'/now.json'}]});
  const fields=['wind','wave','waveDirection','wavePeriod','cloud','current','pressure','sst'];
  const layers = Object.fromEntries(fields.map(name=>[name,layer(name)]));
  await page.route('**/weather/**',route=>{
    const name = route.request().url().split('/weather/')[1];
    if(name==='manifest.json')return route.fulfill({json:{v:1,source:'Onboard',maxAgeMinutes:60,layers:{
      ...layers, radar:layer('radar'), lightning:layer('observations'),
      satellite:{bounds:[-180,-80,180,80],minzoom:0,maxzoom:5,frames:[{valid:now,url:'satellite/now/{z}/{x}/{y}.png'}]},
    }}});
    requested.push(name);
    return route.fulfill({json:{values:[1,2,3,4],north:[5,6,7,8]}});
  });
  await page.goto('/');
  await expect.poll(()=>requested,{timeout:20000}).toEqual(expect.arrayContaining([
    ...fields.map(field=>field+'/now.json'),'radar/now.json','observations/now.json','ndbc.txt','satellite/now/0/0/0.png',
  ]));
  expect(requested[0]).toBe('wind/now.json');
  await expect(page.locator('main')).toHaveAttribute('data-screen','Chart');
});

test('Paloma countdown and continuous layers reuse the full dated run through rapid reversals', async ({page}) => {
  const start = Date.parse('2026-12-22T00:00:00Z');
  await page.clock.setFixedTime(start + 3600000);
  const names = ['wind','gust','current','wave','wavePeriod','waveDirection','swell','swellPeriod','swellDirection'];
  const layers = Object.fromEntries(names.map(field => [field, {
    run: new Date(start).toISOString(), bounds:[-85,4,-70,17],width:2,height:2,
    frames:Array.from({length:5},(_,i)=>({
      valid:new Date(start + i*10800000).toISOString(),
      url:'forecast/20261222T00Z/'+field+'/'+i+'.json',
    })),
  }]));
  let reads = 0, polls = 0;
  await page.route('**/weather/manifest.json',route=>route.fulfill({
    headers:{'Last-Modified':new Date(start + (28 + polls++ * 10)*60000).toUTCString()},
    json:{v:1,source:'Open-Meteo ECMWF/GFS + marine',maxAgeMinutes:720,layers},
  }));
  await page.route('**/weather/forecast/**',route=>{
    reads++;
    const [field, file] = route.request().url().split('/').slice(-2);
    const speed = Number(file[0]) + 1;
    const vector = field === 'wind' || field === 'current';
    return route.fulfill({headers:{'Last-Modified':new Date(start + 25*60000).toUTCString()},
      json:{values:Array(4).fill(speed), ...(vector && {north:Array(4).fill(1)})}});
  });
  await page.goto('/');
  await expect(page.locator('.forecast-tip')).toHaveText('Next forecast ~5h 30m');
  await expect.poll(()=>page.evaluate(async () =>
    (await (await caches.open('paloma-forecast-warm-v1')).keys()).length)).toBe(45);
  await openWeather(page);
  for (const field of ['wind','current','gust','wave','swell']) {
    await page.getByLabel('Weather field',{exact:true}).selectOption(field);
    const flow = page.locator('canvas.'+(field === 'gust' ? 'wind' : field)+'-flow');
    await expect(flow).toBeVisible();
    const same = await flow.evaluate(async canvas=>{
      const range = document.querySelector<HTMLInputElement>('input[aria-label="Viewing time"]')!;
      if (range.step !== 'any') return false;
      for(const h of [.5, 4.25, 8.5, 10.25, 3, .5]) {
        range.value = String(h);
        range.dispatchEvent(new Event('input',{bubbles:true}));
        await new Promise(requestAnimationFrame);
        if (!canvas.isConnected || (canvas as HTMLCanvasElement).hidden || document.querySelector('.stamp')?.textContent?.includes('Loading')) return false;
      }
      return true;
    });
    expect(same, field).toBe(true);
    await expect(page.locator('.stamp time')).toHaveAttribute('datetime','2026-12-22T01:30:00.000Z');
    await expect(page.locator('.forecast-tip')).toHaveText('Next forecast ~5h 30m');
  }
  expect(reads).toBe(45);
});
