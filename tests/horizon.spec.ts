import {test,expect,type Page,type Locator} from '@playwright/test';
import {captureScreen,showChartControls,fixedTraffic} from './capture';
const button=(p:Page|Locator,name:string)=>p.getByRole('button',{name,exact:true});
async function full(p:Page,menu:Locator){
  await expect(menu).toBeVisible();
  const b=(await menu.boundingBox())!, screen=p.viewportSize()!;
  expect(b.width).toBeCloseTo(screen.width,0);
  expect(b.y+b.height).toBeCloseTo(screen.height,0);
  const warning=button(p,'Acknowledge AIS');
  await warning.click({trial:true});
  const rect=(await warning.boundingBox())!;
  expect(b.y).toBeGreaterThanOrEqual(rect.y+rect.height);
  expect(b.y).toBeLessThan(rect.y+rect.height+22);
}
test.beforeEach(async ({page,request})=>{
  await fixedTraffic(page,request,-79.9496,[],true);
  await page.goto('/');await showChartControls(page);await expect(button(page,'Acknowledge AIS')).toBeVisible();
});
test('navigation and chart options use the entire workspace below warnings',async ({page},info)=>{
  await button(page,'More').click();await full(page,page.locator('.pages'));await button(page,'Close pages').click();
  await page.locator('.chart-source').click();await full(page,page.locator('.source-list'));await captureScreen(page,'charts-'+info.project.name);
  await button(page,'Close chart layers').click();
});
test('weather opens directly on the map; a single menu includes observations',async ({page},info)=>{
  await button(page,'Open Weather').click();const choose=button(page,'Choose weather layer');await expect(choose).toBeVisible();
  await expect(page.locator('.stamp')).toContainText('Boat feed');await captureScreen(page,'wind-'+info.project.name);
  const coverage=await page.evaluate(()=>['.time-inspector','.time-axis','header','footer'].reduce((n,s)=>{const el=document.querySelector(s);if(!el)return n;const b=el.getBoundingClientRect();return n+b.width*b.height/(innerWidth*innerHeight)},0));
  console.log('menu fraction',coverage);expect(coverage).toBeLessThanOrEqual(.2);
  const time=page.getByRole('slider',{name:'Viewing time'});await time.fill('6');
  await choose.click();const menu=page.getByRole('dialog',{name:'Weather layers'});await full(page,menu);
  await captureScreen(page,'layers-'+info.project.name);
  await expect(button(menu,'Lightning')).toBeVisible();await expect(button(menu,'Radar')).toBeVisible();
  await button(menu,'Waves').click();await expect(choose).toHaveText(/Forecast\s*Waves/);await expect(time).toHaveValue('6');
  await button(page,'Timeline options').click();await full(page,page.locator('.timeline-options'));await expect(time).toBeHidden();
  await button(page,'Close playback settings').click();await expect(page.locator('.timeline-options')).toHaveCount(0);
  await button(page,'Forecast details').click();await full(page,page.locator('.time-inspector'));await button(page,'Forecast details').click();
  await button(page,'Open Chart').click();await expect(page.locator('.stamp')).toHaveCount(0);
});
test('zoom remains tappable clear of the lower timeline and compass',async({page},info)=>{
  await button(page,'Open Weather').click();await expect(page.locator('.stamp')).toContainText('Boat feed');
  for (const [width,height] of [[390,844],[320,568],[667,375],[568,320]]) {
    await page.setViewportSize({width,height});await expect(page.locator('.time-axis')).toBeInViewport({ratio:.99});
    const zoom=page.locator('.maplibregl-ctrl-zoom-out');
    await zoom.click({trial:true,timeout:2200});
    await page.locator('.maplibregl-ctrl-zoom-in').click({trial:true,timeout:2000});
    await page.locator('.center').click({trial:true,timeout:2000});
    const key=(await page.locator('.weather-legend').boundingBox())!;
    const scale=(await page.locator('.maplibregl-ctrl-scale').boundingBox())!;
    expect(key.y+key.height).toBeLessThanOrEqual(scale.y);
    await button(page,'Choose weather layer').click({trial:true});
    await button(page,'Forecast details').click({trial:true});await button(page,'Open Chart').click({trial:true});
    const area=await page.evaluate(()=>['.time-inspector','.time-axis'].reduce((n,s)=>{const b=document.querySelector(s)!.getBoundingClientRect();return n+b.width*b.height/(innerWidth*innerHeight)},0));
    expect(area).toBeLessThanOrEqual(.20);await captureScreen(page,'wind-'+width+'-'+info.project.name);
  }
});
test('phone chart has direct access to map options without opening the rail',async({page},info)=>{
  const fullChart=button(page,'Full chart');
  if(!await fullChart.isVisible() || !await page.evaluate(()=>matchMedia('(max-width:600px)').matches))return;
  await fullChart.click();await expect(button(page,'Show controls')).toBeVisible();
  await captureScreen(page,'chart-'+info.project.name);
  await button(page,'Map options').click({timeout:2200});
  await full(page,page.locator('.source-list'));await button(page,'Close chart layers').click();
  await expect(button(page,'Show controls')).toBeVisible();
});
