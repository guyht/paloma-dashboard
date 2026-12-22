import { test, expect } from '@playwright/test';
test.use({ serviceWorkers:'block' });

test('a fast wind drag paints the field without rebuilding the particle canvas for each hour', async ({page,request})=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  const start=Date.now();
  await page.clock.setFixedTime(start);
  // The moving simulator sometimes crosses a masked land cell. Sample a
  // fixed offshore position so this test exercises wind instead of the mask.
  const own=await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*',socket=>socket.send(JSON.stringify({
    context:own,updates:[{timestamp:new Date(start).toISOString(),values:[{
      path:'navigation.position',value:{longitude:-79.95,latitude:10.4},
    }]}],
  })));
  const frames=Array.from({length:9},(_,i)=>({valid:new Date(start+i*10800000).toISOString(),url:`wind/f${i}.json`}));
  await page.route('**/weather/manifest.json',r=>r.fulfill({json:{v:1,source:'Wind test',maxAgeMinutes:360,
    layers:{gust:{run:new Date(start).toISOString(),frames:frames.map(f=>({...f,url:f.url.replace('wind/','gust/')})),width:2,height:2,bounds:[-81,8,-78,11]},wind:{run:new Date(start).toISOString(),frames,width:2,height:2,bounds:[-81,8,-78,11]}}}}));
  await page.route('**/weather/wind/*.json',r=>r.fulfill({json:{values:Array(4).fill(r.request().url().includes('f0.json') ? -2 : 2),north:Array(4).fill(-10)}}));
  await page.route('**/weather/gust/*.json',r=>r.fulfill({json:{values:[15,16,17,18]}}));
  await page.goto('/');
  await expect.poll(()=>page.evaluate(async()=> (await (await caches.open('paloma-forecast-warm-v1')).keys()).filter(k=>k.url.includes('/wind/')).length),{timeout:15000}).toBe(9);
  await page.getByRole('button',{name:'Open Weather',exact:true}).click();
  const flow=page.locator('canvas.wind-flow');
  await expect(flow).toHaveCount(1);
  const sameCanvas=await page.getByRole('slider',{name:'Viewing time'}).evaluate(async el=>{
    const canvas=document.querySelector('canvas.wind-flow');
    for(const h of [1.5,3,6,9,12,15,18,21,24,13.5,7.5,1.5]){
      (el as HTMLInputElement).value=String(h);
      el.dispatchEvent(new Event('input',{bubbles:true}));
      await Promise.resolve();await Promise.resolve();
      if(!document.querySelector('[aria-label="Weather field legend"]'))throw Error('missing field');
      if(!canvas || canvas !== document.querySelector('canvas.wind-flow')) return false;
    }
    return true;
  });
  expect(errors).toEqual([]);
  expect(sameCanvas).toBe(true);
  await expect(page.getByRole('slider',{name:'Viewing time'})).toHaveValue('1.5');
  await expect(page.locator('.stamp [role=status] time')).toHaveAttribute('datetime', new Date(start+5400000).toISOString());
  await expect(page.locator('.stamp [role=status]')).toContainText('10.0 kn from 0°');
  await expect(flow).toHaveCount(1);
  await page.getByRole('button',{name:'Play',exact:true}).click();
  await expect.poll(()=>page.getByRole('slider',{name:'Viewing time'}).evaluate(el => {
    const hour = (el as HTMLInputElement).valueAsNumber;
    return hour > 1.5 && !Number.isInteger(hour*2);
  })).toBe(true);
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  expect(errors).toEqual([]);
});

test('a burst of trackpad events changes the visible hour once, including on reversal', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name:'Open Weather',exact:true}).click();
  const range = page.getByRole('slider', {name:'Viewing time'});
  await expect(range).toBeVisible();
  const burst = (deltaY: number) => range.evaluate(async (input, deltaY) => {
    const positions: string[] = [];
    const read = () => positions.push((input as HTMLInputElement).value);
    input.addEventListener('input', read);
    for (let i = 0; i < 18; i++) {
      input.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
    }
    await new Promise(requestAnimationFrame);
    input.removeEventListener('input', read);
    return positions;
  }, deltaY);
  expect(await burst(16)).toEqual(['6']);
  await expect(range).toHaveValue('6');
  expect(await burst(-16)).toEqual(['0']);
  await expect(range).toHaveValue('0');
  await expect(page.getByRole('button', {name:'Choose weather layer'})).toBeVisible();
});

test('leaving fractional wind time synchronizes the discrete layer, cursor and native range', async ({page}) => {
  const start = Date.now();
  await page.clock.setFixedTime(start);
  await page.goto('/');
  await page.getByRole('button',{name:'Open Weather',exact:true}).click();
  const range = page.getByRole('slider',{name:'Viewing time'});
  await expect(range).toHaveAttribute('step','any');
  await range.fill('1.5');
  await page.getByRole('button',{name:'Choose weather layer'}).click();
  await page.getByRole('button',{name:'Gusts',exact:true}).click();
  await expect(range).toHaveValue('2');
  await expect(range).toHaveAttribute('aria-valuetext', /2 hours ahead/);
  await expect(page.locator('.time-axis .cursor time')).toHaveAttribute('datetime',new Date(start+7200000).toISOString());
  await range.press('ArrowRight');
  await expect(range).toHaveValue('3');
});
