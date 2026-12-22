import {openRoutes} from './route-picker';
import { test, expect } from '@playwright/test';
import { captureScreen, fixedTraffic, waitForChart } from './capture';

test.use({serviceWorkers:'block'});

test('a slow coastline does not hold up chart discovery or the local raster', async ({page})=>{
  let release!:()=>void;
  const gate=new Promise<void>(r=>release=r);
  let waiting=false, requested=false;
  await page.route('**/*land-10m*.json',async r=>{waiting=true;await gate;await r.continue()});
  await page.route('**/signalk/v2/api/resources/charts',r=>r.fulfill({json:{sonar:{name:'Local sonar',format:'png',url:'/signalk/chart-tiles/sonar/{z}/{x}/{y}'}}}));
  await page.route('**/signalk/chart-tiles/sonar/**',r=>{requested=true;return r.abort()});
  try {
    await page.goto('/',{waitUntil:'domcontentloaded'});
    await expect.poll(()=>waiting).toBe(true);
    await expect.poll(()=>requested).toBe(true);
  } finally {release()}
  await waitForChart(page);
});

async function phoneTraffic(page: import('@playwright/test').Page, request: import('@playwright/test').APIRequestContext, launchLongitude: number) {
  await page.setViewportSize({width:390,height:844});
  await fixedTraffic(page,request,launchLongitude);
  await page.goto('/'); await waitForChart(page);
}

test('a caution-only AIS contact remains visible and actionable even with marks hidden', async ({page,request}) => {
  await page.addInitScript(()=>localStorage.setItem('paloma-chart-ais','off'));
  await phoneTraffic(page,request,-79.9535);
  await expect(page.getByText('AIS contacts hidden')).toBeVisible();
  const caution=page.getByRole('button',{name:'Traffic 1 · 0 danger, 1 caution'});
  await expect(caution).toBeVisible();
  await expect(caution).toContainText('1 caution');
  await caution.click();
  await expect(page.getByRole('complementary',{name:'AIS traffic'})).toBeVisible();
});

test('focused chart keeps AIS danger visible and all inspector actions tappable', async ({page,request}) => {
  await phoneTraffic(page,request,-79.9512);
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await expect(btn('Show controls')).toBeVisible();
  await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
  await page.locator('.traffic-marker').first().press('Enter');
  const card=page.getByRole('dialog',{name:'AIS vessel'});
  await expect(card).toBeVisible();
  for (const name of ['Watch contact','Fit both vessels','Open in Traffic']) {
    const target=card.getByRole('button',{name,exact:true});
    await expect(target).toBeVisible();
    await expect.poll(()=>target.evaluate(el=>{
      const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })).toBe(true);
  }
  await btn('Close vessel').click();
  await expect(btn('Show controls')).toBeVisible();
});

test('a saved route at a vessel never takes the AIS tap when controls expand', async ({page,request})=>{
  await page.route('**/signalk/v2/api/resources/routes', r => r.fulfill({json:{
    crossing:{name:'Test crossing', feature:{type:'Feature',properties:{},geometry:{
      type:'LineString',coordinates:[[-79.9535,9.38],[-79.8,9.25]]
    }}}
  }}));
  await phoneTraffic(page,request,-79.9535);
  await page.getByRole('button',{name:'Show controls'}).click();
  const finish=page.getByRole('button',{name:'Finish · Test crossing'});
  await expect(finish).toBeVisible();
  const card=page.getByRole('dialog',{name:'AIS vessel'});
  for (const selector of ['.traffic-marker','.traffic-chart-label']) {
    const target=page.locator(selector);
    await expect(target).toBeVisible();
    await expect.poll(()=>target.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })).toBe(true);
    await target.click();
    await expect(card).toContainText('Test launch');
    const close=card.getByRole('button',{name:'Close vessel'});
    await expect(close).toBeInViewport({ratio:0.99});
    await close.click();
    await expect(finish).toBeVisible();
  }
  await finish.click();
  await expect(page.getByLabel('Route name',{exact:true})).toHaveValue('Test crossing');
});

test('an offset route flag cannot take the outer AIS touch area and returns when clear', async ({page,request})=>{
  // At the initial zoom the flag is 40 CSS pixels west of the contact.
  const longitude = -80.01;
  const start = longitude - 40 * 360 / (512 * 2 ** 9);
  await page.route('**/signalk/v2/api/resources/routes', r => r.fulfill({json:{
    edge:{name:'Edge test',feature:{type:'Feature',properties:{},geometry:{
      type:'LineString',coordinates:[[start,9.38],[-79.8,9.25]]
    }}}
  }}));
  await phoneTraffic(page,request,longitude);
  await page.getByRole('button',{name:'Show controls'}).click();
  await expect(page.getByRole('button',{name:'Finish · Edge test'})).toBeVisible();
  const marker=page.locator('.traffic-marker');
  await expect.poll(()=>marker.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left-6,r.top+r.height/2));
  })).toBe(true);
  const flag=page.getByRole('button',{name:'Start · Edge test'});
  await expect(flag).toHaveCount(0);
  await page.getByRole('button',{name:'Zoom in',exact:true}).click();
  await expect(flag).toBeVisible();
});

test('undated radar keeps its warning when the controls fold away', async ({page,request})=>{
  await page.route('**/signalk/v2/api/resources/charts',r=>r.fulfill({json:{'nws-radar-caribbean':{
    identifier:'nws-radar-caribbean',name:'NWS Caribbean',format:'png',url:'/signalk/chart-tiles/nws-radar-caribbean/{z}/{x}/{y}'
  }}}));
  await page.route('**/signalk/chart-tiles/nws-radar-caribbean/**',r=>r.fulfill({path:'test-server/sensors/satellite.png',contentType:'image/png'}));
  // Settle the warning band before targeting a checkbox in the chart below it.
  await phoneTraffic(page,request,-79.9512);
  await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Show controls'}).click();
  const sources=page.getByRole('button',{name:/Chart sources$/});
  await sources.click();
  await page.getByRole('checkbox',{name:'Radar · NWS Caribbean'}).check();
  await page.getByRole('button',{name:'Close chart layers',exact:true}).click();
  const caption=page.getByText('NWS Caribbean · Observation time unavailable',{exact:true});
  await expect(caption).toBeVisible();
  await page.getByRole('button',{name:'Full chart',exact:true}).click();
  await expect(page.locator('.chart-dock')).toBeVisible();
  await expect(caption).toBeVisible();
  await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
});

test('phone chart fills the available glass and controls unfold in place',async ({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');await waitForChart(page);
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  const chart=page.locator('.chart'); const canvas=page.locator('.chart .canvas canvas.maplibregl-canvas');
  const original=await canvas.elementHandle();
  await captureScreen(page,'focus-'+info.project.name);
  const initialWarning=await page.locator('[aria-label="Acknowledge AIS"],.traffic-alarm').count();
  for (const [width,height] of [[390,844],[844,390],[320,568],[402,713]]) {
    await page.setViewportSize({width,height});
    await expect(btn('Show controls')).toBeVisible();
    await expect(page.locator('header')).toBeHidden();await expect(page.locator('footer')).toBeHidden();
    await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeHidden();
    await expect(page.locator('.measure')).toBeHidden();await expect(page.locator('.chart-switch')).toBeHidden();
    await expect(page.locator('.pins')).toHaveCount(0);
    await expect(btn('Open Weather')).toBeVisible();
    await expect.poll(()=>chart.evaluate(el=>{const b=el.getBoundingClientRect();return Math.round(Math.abs(b.bottom-innerHeight)+Math.abs(b.width-innerWidth))})).toBeLessThan(2);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
    for (const label of ['Show controls','Open Weather','Center on vessel']) {
      const box=await btn(label).boundingBox();expect(box?.height).toBeGreaterThanOrEqual(44);expect(box?.width).toBeGreaterThanOrEqual(44);
    }
  }
  if(initialWarning)await expect(page.locator('[aria-label="Acknowledge AIS"],.traffic-alarm').first()).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await captureScreen(page,'full-'+info.project.name);
  await btn('Show controls').click();await expect(btn('More')).toBeVisible();
  await expect(page.locator('.chart-switch')).toBeVisible();await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible();
  await captureScreen(page,'controls-'+info.project.name);
  await btn('Full chart').click();await expect(btn('Show controls')).toBeVisible();
  await btn('Open Weather').click();await expect(page.getByRole('complementary',{name:'Weather forecast'})).toBeVisible();
  await btn('Open Chart').click();await expect(btn('Show controls')).toBeVisible();
  await btn('Show controls').click();await openRoutes(page);await expect(btn('Find route')).toBeVisible();
  await btn('Close Routes').click();await expect(btn('Show controls')).toBeVisible();
  await page.setViewportSize({width:1024,height:768});await expect(btn('Show controls')).toHaveCount(0);
  await expect(page.locator('.panel-slot')).toBeVisible();await expect(page.locator('header')).toBeVisible();
  expect(await original?.evaluate(el=>el.isConnected)).toBe(true);
});
