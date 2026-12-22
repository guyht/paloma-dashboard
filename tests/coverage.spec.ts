import {test,expect} from '@playwright/test';
import {captureScreen,fixedTraffic,showChartControls} from './capture';
import {checkReadout} from './readout';

test.use({serviceWorkers:'block'});
test('local radar stays accessible from the map without opting into RainViewer',async({page,request})=>{
  await fixedTraffic(page,request,-79.9496,[],true);
  let external = false;
  await page.route('https://**.rainviewer.com/**', r => {external=true;return r.abort()});
  await page.goto('/'); await showChartControls(page);
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await btn('Open Weather').click();await btn('Choose weather layer').click();
  await expect(btn('Local radar')).toBeVisible();await btn('Local radar').click();
  await expect(page.locator('.stamp')).toContainText('dBZ');
  await expect(btn('Choose weather layer')).toContainText('Observed');expect(external).toBe(false);
});
test('outside NOAA the forecast and selected lightning report have distinct status',async({page,request})=>{
  const id=await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*',s=>s.send(JSON.stringify({context:id,updates:[{timestamp:new Date().toISOString(),values:[{path:'navigation.position',value:{longitude:12,latitude:40}}]}]})));
  await page.route('https://noaa-goes19.s3.amazonaws.com/**',r=>r.abort());
  await page.goto('/');await showChartControls(page);
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await btn('Open Weather').click();await expect(page.locator('.stamp')).toContainText('Boat feed');
  await expect(page.getByText(/outside NOAA coverage/i)).toHaveCount(0);
  await btn('Choose weather layer').click();await btn('Lightning').click();
  await expect(page.locator('.stamp')).toContainText(/outside NOAA coverage/i);
  await btn('Forecast').click();await expect(page.getByText(/outside NOAA coverage/i)).toHaveCount(0);
});
test('sea motion can be paused with the same control as wind',async({page,request})=>{
  await fixedTraffic(page,request,-79.9496,[],true);
  await page.goto('/');await showChartControls(page);
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await btn('Open Weather').click();await btn('Choose weather layer').click();await btn('Waves').click();
  await expect(page.locator('canvas.wave-flow')).toBeVisible();
  await btn('Forecast details').click();const trails=page.getByRole('checkbox',{name:'Animated wave trails'});
  await expect(trails).toBeChecked();await trails.uncheck();await btn('Forecast details').click();
  await expect(page.locator('canvas.wave-flow')).toHaveCount(0);await expect(page.locator('canvas.weather-arrows')).toBeVisible();
});
test('short portrait windows retain the layer controls and a usable timeline',async({page,request},info)=>{
  await fixedTraffic(page,request,-79.9496,[],true);
  await page.goto('/');await showChartControls(page);
  await page.getByRole('button',{name:'Open Weather'}).click();
  await page.setViewportSize({width:320,height:350});
  await expect(page.locator('.stamp')).toContainText('Boat feed');
  await expect(page.locator('.stamp')).toContainText(/kn from/);
  await checkReadout(page);
  const fraction = await page.evaluate(()=>['.time-axis','.time-inspector'].reduce((n,s)=>{const b=document.querySelector(s)!.getBoundingClientRect();return n+b.width*b.height/(innerWidth*innerHeight)},0));
  expect(fraction).toBeLessThanOrEqual(0.2);
  await captureScreen(page,'short-window-'+info.project.name);
  const slider=page.getByRole('slider',{name:'Viewing time'});
  expect((await slider.boundingBox())!.width).toBeGreaterThan(70);
  await slider.click();await expect(slider).not.toHaveValue('0');
  await page.getByRole('button',{name:'Forecast details'}).click({trial:true});
});
