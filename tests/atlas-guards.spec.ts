import {test,expect} from '@playwright/test';
import {waitForChart} from './capture';

for(const roundTrip of [false,true]) test(`lightning scrubbing preserves weather zoom and restores the original chart (round trip: ${roundTrip})`,async({page})=>{
  await page.route('**/weather/manifest.json',async r=>{
    const data=await (await r.fetch()).json();
    data.layers={wind:{...data.layers.wind,bounds:[-85,6,-75,13]}};
    await r.fulfill({json:data});
  });
  await page.route('https://noaa-goes19.s3.amazonaws.com/**',r=>r.abort());
  await page.goto('/');await waitForChart(page);
  const zoom=async()=>Number((await page.locator('.canvas').getAttribute('data-view'))?.split(',')[2]);
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await expect.poll(zoom).toBe(9);
  await button('Open Weather').click();
  await expect.poll(zoom).toBeLessThan(9);
  await button('Open Chart').click();
  await expect.poll(zoom).toBe(9);
  await button('Open Weather').click();
  await expect.poll(zoom).toBeLessThan(9);
  await page.getByLabel('Viewing time').fill('6');
  await button('Choose weather layer').click();
  await page.getByRole('button',{name:'Lightning'}).click();
  await expect(page.getByLabel('Lightning scan')).toHaveValue('120');
  const auto=await zoom();await button('Zoom in').click();
  await expect.poll(zoom).toBeCloseTo(auto+1,3);
  if(roundTrip){
    await button('Zoom out').click();
    await expect.poll(zoom).toBeCloseTo(auto,3);
  }
  await page.getByLabel('Lightning scan').fill('90');
  await expect.poll(zoom).toBeCloseTo(roundTrip ? auto : auto+1,3);
  await button('Forecast').click();
  await expect(page.getByLabel('Viewing time')).toHaveValue('6');
  await expect.poll(zoom).toBeCloseTo(roundTrip ? auto : auto+1,3);
  // Leaving Weather restores the saved chart camera, independent of Weather's zoom.
  await button('Open Chart').click();
  await expect(page.getByLabel('Viewing time')).toHaveCount(0);
  await expect.poll(zoom).toBe(9);
});

for(const missing of [false,true]) test(`gust vector without a matching mean wind does not imply motion (missing run: ${missing})`,async({page})=>{
  await page.route('**/weather/manifest.json',async r=>{
    const data=await (await r.fetch()).json();
    if(missing) delete data.layers.wind.run;
    else data.layers.wind.run=new Date(Date.now()-3600000).toISOString();
    await r.fulfill({json:data});
  });
  await page.route('**/weather/gust/*.json',r=>r.fulfill({json:{values:Array(320).fill(0),north:Array(320).fill(24)}}));
  await page.goto('/');await waitForChart(page);
  await page.getByRole('button',{name:'Open Weather'}).click();
  await page.getByLabel('Weather field',{exact:true}).selectOption('gust');
  await expect(page.locator('.stamp')).toContainText('24.0 kn');
  await expect(page.locator('canvas.wind-flow,canvas.weather-arrows')).toHaveCount(0);
});

test('gust streams follow matched east wind rather than the gust north component',async({page})=>{
  await page.route('**/weather/gust/*.json',r=>r.fulfill({json:{values:Array(320).fill(0),north:Array(320).fill(24)}}));
  await page.route('**/weather/wind/*.json',r=>r.fulfill({json:{values:Array(320).fill(18),north:Array(320).fill(0)}}));
  await page.goto('/');await waitForChart(page);
  await page.getByRole('button',{name:'Open Weather'}).click();
  await page.getByLabel('Weather field',{exact:true}).selectOption('gust');
  await expect(page.locator('.stamp')).toContainText('24.0 kn');
  await expect.poll(()=>page.locator('canvas.wind-flow').evaluate((c:HTMLCanvasElement)=>{
    const data=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data;
    let horizontal=0,vertical=0;
    for(let i=3+4*c.width;i<data.length;i+=4) if(data[i]>120){
      if(data[i-4]>120) horizontal++;
      if(data[i-4*c.width]>120) vertical++;
    }
    return horizontal>vertical && horizontal>50;
  })).toBe(true);
});
