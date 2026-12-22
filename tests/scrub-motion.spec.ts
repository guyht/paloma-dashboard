import { test, expect } from '@playwright/test';
test.use({ serviceWorkers:'block' });

test('a fast wind drag paints the field without rebuilding the particle canvas for each hour', async ({page})=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  const start=Date.now();
  await page.clock.setFixedTime(start);
  const frames=Array.from({length:9},(_,i)=>({valid:new Date(start+i*10800000).toISOString(),url:`wind/f${i}.json`}));
  await page.route('**/weather/manifest.json',r=>r.fulfill({json:{v:1,source:'Wind test',maxAgeMinutes:360,
    layers:{gust:{run:new Date(start).toISOString(),frames:frames.map(f=>({...f,url:f.url.replace('wind/','gust/')})),width:2,height:2,bounds:[-81,8,-78,11]},wind:{run:new Date(start).toISOString(),frames,width:2,height:2,bounds:[-81,8,-78,11]}}}}));
  await page.route('**/weather/wind/*.json',r=>r.fulfill({json:{values:[10,11,12,13],north:[3,2,1,0]}}));
  await page.route('**/weather/gust/*.json',r=>r.fulfill({json:{values:[15,16,17,18]}}));
  await page.goto('/');
  await expect.poll(()=>page.evaluate(async()=> (await (await caches.open('paloma-forecast-warm-v1')).keys()).length)).toBe(12);
  await page.getByRole('button',{name:'Open Weather',exact:true}).click();
  const flow=page.locator('canvas.wind-flow');
  await expect(flow).toHaveCount(1);
  const count=await page.getByRole('slider',{name:'Viewing time'}).evaluate(async el=>{
    let count=0;
    for(const h of [3,6,9,12,15,18,21,24]){
      (el as HTMLInputElement).value=String(h);
      el.dispatchEvent(new Event('input',{bubbles:true}));
      await Promise.resolve();await Promise.resolve();
      if(!document.querySelector('[aria-label="Weather field legend"]'))throw Error('missing field');
      if(document.querySelector('canvas.wind-flow'))count++;
    }
    return count;
  });
  expect(errors).toEqual([]);
  expect(count).toBe(0);
  await expect(flow).toHaveCount(1);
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
