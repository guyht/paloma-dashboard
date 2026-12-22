import {test,expect} from '@playwright/test';
import {captureScreen,fixedTraffic,waitForChart} from './capture';
import {checkReadout} from './readout';

test.use({serviceWorkers:'block'});
test('radar requests the selected scan, surfaces failed tiles and returns to the same forecast', async({page,request},info)=>{
  await fixedTraffic(page,request,-79.9496,[],true);
  const requested=new Set<string>();
  await page.route('https://api.rainviewer.com/**',route=>route.fulfill({headers:{'access-control-allow-origin':'*'},json:{
    host:'https://tilecache.rainviewer.com',radar:{past:['old','recent'].map((id,i)=>({time:Math.floor(Date.now()/1000)-((2-i)*600),path:'/v2/radar/'+id}))}
  }}));
  await page.route('https://tilecache.rainviewer.com/**',route=>{requested.add(new URL(route.request().url()).pathname.split('/')[3]);return route.abort()});
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.name));
  await page.goto('/');await waitForChart(page);
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await btn('Open Weather').click();await expect(page.locator('.stamp')).toContainText('Boat feed');
  const time=page.getByRole('slider',{name:'Viewing time'});await time.fill('6');
  const canvas=await page.locator('.maplibregl-canvas').elementHandle();
  {
    const mode='Radar';
    await btn('Choose weather layer').click();await btn(mode).click();
    await expect(btn('Choose weather layer')).toHaveText(new RegExp('Observed\\s*'+mode));
    await expect(page.locator('.forecast-body')).toBeHidden();
    const slider=page.getByRole('slider',{name:mode+' scan'});
    await expect(slider).toHaveValue('1');
    await expect.poll(()=>requested.has('recent')).toBe(true);
    await expect(page.locator('.observation-caption').filter({hasText:/unavailable/}).first()).toBeVisible();
    await slider.fill('0');await expect.poll(()=>requested.has('old')).toBe(true);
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
