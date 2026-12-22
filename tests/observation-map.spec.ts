import {test,expect} from '@playwright/test';
import {captureScreen,fixedTraffic,waitForChart} from './capture';
import {checkReadout} from './readout';

test.use({serviceWorkers:'block'});
test('both observation layers request the selected scan, surface failed tiles and return to the same forecast', async({page,request},info)=>{
  await fixedTraffic(page,request,-79.9496,[],true);
  const now=Math.floor(Date.now()/900000)*900000;
  const frames=[now-1800000, now-900000].map(time=>({valid:new Date(time).toISOString()}));
  const requested=new Set<string>();
  await page.route('**/weather/observations/manifest.json',route=>route.fulfill({json:{lightning:{id:'noaa-density',status:'available',cadenceMinutes:15,frames}}}));
  await page.route('https://api.rainviewer.com/**',route=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{
    host:'https://tilecache.rainviewer.com',radar:{past:['old','recent'].map((id,i)=>({time:Math.floor(Date.now()/1000)-((2-i)*600),path:'/v2/radar/'+id}))}
  }}));
  await page.route('https://tilecache.rainviewer.com/**',route=>{requested.add(new URL(route.request().url()).pathname.split('/')[3]);return route.abort()});
  await page.route('https://nowcoast.noaa.gov/**',route=>{const url=new URL(route.request().url());if(url.searchParams.has('BBOX'))requested.add(url.searchParams.get('TIME')!);return route.abort()});
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.name));
  await page.goto('/');await waitForChart(page);
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await btn('Open Weather').click();await expect(page.locator('.stamp')).toContainText('Boat feed');
  const time=page.getByRole('slider',{name:'Viewing time'});await time.fill('6');
  const canvas=await page.locator('.maplibregl-canvas').elementHandle();
  for(const mode of ['Radar','Lightning']){
    await btn('Choose weather layer').click();await btn(mode).click();
    await expect(btn('Choose weather layer')).toHaveText(new RegExp('Observed\\s*'+mode));
    await expect(page.locator('.forecast-body')).toBeHidden();
    const slider=page.getByRole('slider',{name:mode+' scan'});
    await expect(slider).toHaveValue('1');
    await expect.poll(()=>requested.has(mode==='Radar'?'recent':frames[1].valid)).toBe(true);
    await expect(page.locator('.observation-caption').filter({hasText:/unavailable/}).first()).toBeVisible();
    await slider.fill('0');await expect.poll(()=>requested.has(mode==='Radar'?'old':frames[0].valid)).toBe(true);
    const initial=page.viewportSize()!;
    await page.setViewportSize({width:320,height:568});
    await checkReadout(page);
    await captureScreen(page,mode+'-320-'+info.project.name);
    await page.setViewportSize(initial);
    await btn('Latest').click();await expect(slider).toHaveValue('1');
    await btn('Acknowledge AIS').click({trial:true});
    await btn('Forecast').click();await expect(time).toHaveValue('6');
    await expect(page.locator('.observation-caption')).toHaveCount(0);
    expect(await canvas!.evaluate(el=>el===document.querySelector('.maplibregl-canvas'))).toBe(true);
  }
  expect(errors).toEqual([]);
});
