import {test,expect,type Page} from '@playwright/test';
import {fixedTraffic,showChartControls} from './capture';
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true});
async function more(p:Page,name:string){
  await button(p,'More').click();
  await p.locator('.pages').getByRole('button',{name,exact:true}).click();
}
async function portrait(page: Page, width=390, height=844) {
  const startsOnDesktop=page.viewportSize()!.width>600;
  await page.setViewportSize({width,height});
  // Wait for matchMedia to mount the folded dock after leaving desktop.
  if(startsOnDesktop) await button(page,'Show controls').click();
  await expect(button(page,'Open Routes')).toBeInViewport();
}
test.beforeEach(async({page,request})=>{
  await fixedTraffic(page,request,-79.9496,[],true);
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
});
test('the same in-place sheet enlarges each chart tool without losing the map or safety band',async({page})=>{
  await portrait(page);
  const canvas=await page.locator('canvas.maplibregl-canvas').elementHandle();
  for(const name of ['Routes','Traffic','Waypoints','Chart notes','Tides','History']){
    if(name==='Routes')await button(page,'Open Routes').click();
    else if(name==='Traffic')await page.locator('.traffic-toggle').click();
    else await more(page,name);
    const sheet=page.locator('aside:not(.weather-panel),.time-inspector').filter({visible:true}).first();
    const grow=button(page,'Expand panel');
    await expect(grow).toBeInViewport({ratio:1,timeout:2200});
    if(name==='Tides')await expect(sheet.getByText(/Predicted range today/)).toBeVisible();
    const initial=(await sheet.boundingBox())!.height;
    if(name==='Traffic')await expect(page.locator('.contact-list .target-row').first()).toBeInViewport({ratio:0.85});
    await grow.click();
    await expect.poll(async()=>(await sheet.boundingBox())!.height).toBeGreaterThan(initial+42);
    await button(page,'Acknowledge AIS').click({trial:true});
    await button(page,'More').click({trial:true});
    await sheet.evaluate(el=>el.scrollTop=el.scrollHeight);
    await expect(button(page,'Reduce panel')).toBeInViewport({ratio:1});
    await button(page,'Reduce panel').click();
    await expect.poll(async()=>Math.abs((await sheet.boundingBox())!.height-initial)).toBeLessThan(4);
    await expect(page.locator('canvas.maplibregl-canvas')).toHaveCount(1);
    expect(await canvas!.evaluate(el=>el===document.querySelector('canvas.maplibregl-canvas'))).toBe(true);
  }
});
test('systems give the whole display to readings while the same chart stays mounted',async({page})=>{
  const canvas=await page.locator('canvas.maplibregl-canvas').elementHandle();
  for(const name of ['Energy','Vessel']){
    await more(page,name);
    const panel=page.locator('.system-panel');
    const area=await panel.boundingBox();
    expect(area!.height).toBeGreaterThan(page.viewportSize()!.height*0.64);
    expect(area!.width).toBeGreaterThan(page.viewportSize()!.width*0.9);
    await button(page,'Acknowledge AIS').click({trial:true});
    await expect(page.locator('.chart')).toBeHidden();
    await expect(page.locator('.workspace .readings')).toHaveCount(0,{timeout:1200});
    if(name==='Vessel'){
      await page.getByRole('tab',{name:'Sensors'}).click();
      await expect(page.getByPlaceholder('Path or source')).toBeInViewport();
      await page.getByRole('tab',{name:'Alerts'}).click();
      await expect(page.getByRole('tab',{name:'Alerts'})).toHaveAttribute('aria-selected','true');
    }
  }
  await button(page,'Open Chart').click();
  await expect(page.locator('.chart')).toBeVisible();
  await expect(page.locator('canvas.maplibregl-canvas')).toHaveCount(1);
  expect(await canvas!.evaluate(el=>el===document.querySelector('canvas.maplibregl-canvas'))).toBe(true);
});
test('chart sheets share day and night surfaces and preserve controls on a narrow phone',async({page})=>{
  await portrait(page,320,568);
  const colour = (selector:string)=>page.locator(selector).evaluate(el=>getComputedStyle(el).backgroundColor);
  const surfaces = new Set<string>();
  for(const theme of ['day','night']){
    if(theme==='night'){
      await button(page,'More').click();
      await button(page,'Night display').click();
    }
    await button(page,'Open Routes').click();
    const background=await colour('.sheet-body');
    surfaces.add(background);
    for(const name of ['Routes','Waypoints','Chart notes','Tides','History','Traffic']){
      if(name==='Traffic')await page.locator('.traffic-toggle').click();
      else if(name!=='Routes')await more(page,name);
      const panel=page.locator('.sheet-body');
      if(name==='Tides')await expect(panel.getByText(/Predicted range today/)).toBeVisible();
      await expect(panel).toHaveCSS('background-color',background,{timeout:1000});
      await expect(panel.locator('.sheet-head')).toHaveCSS('background-color',await colour('footer'));
      expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth),name).toBeLessThanOrEqual(1);
      const half=await panel.evaluate(el=>el.clientHeight);
      await button(page,'Expand panel').click();
      if(name==='History')expect(await panel.evaluate(el=>el.clientHeight)).toBeGreaterThan(half+42);
      const overlaps=await page.evaluate(()=>{
        const boxes=Array.from(document.querySelectorAll('.chart-source,.measure,.center,.maplibregl-ctrl-group button'))
          .map(el=>el.getBoundingClientRect()).filter(b=>b.width && b.height);
        return boxes.some((b,i)=>boxes.slice(i+1).some(c=>b.left<c.right && c.left<b.right && b.top<c.bottom && c.top<b.bottom));
      });
      expect(overlaps,name).toBe(false);
      await button(page,'Reduce panel').click();
      await button(page,'Acknowledge AIS').click({trial:true});
    }
  }
  expect(surfaces.size).toBe(2);
});

test('a short portrait window still exposes the panel body under a warning',async({page})=>{
  await portrait(page);
  await more(page,'Chart notes');
  await button(page,'Expand panel').click();
  await page.setViewportSize({width:320,height:350});
  const sheet=page.locator('.sheet-body');
  await expect.poll(()=>sheet.evaluate(el=>el.clientHeight-el.querySelector('.sheet-head')!.clientHeight),{timeout:1800}).toBeGreaterThanOrEqual(44);
  await button(page,'Acknowledge AIS').click({trial:true});
  await expect(sheet).toBeInViewport({ratio:0.99});
  await more(page,'History');
  await expect(button(page,'Back to live')).toBeInViewport({ratio:1,timeout:2500});
  const date=page.getByRole('combobox',{name:'Start date (UTC)'});
  await date.evaluate(el=>el.scrollIntoView({block:'end'}));
  await date.click({trial:true,timeout:3000});
  await button(page,'Acknowledge AIS').click({trial:true});
  await button(page,'Back to live').click();
  await expect(sheet).toHaveCount(0);
});

test('full chart from instrument pages leaves instruments but not the warning',async({page})=>{
  await portrait(page);
  for(const name of ['Energy','Vessel']){
    await more(page,name);
    await button(page,'Full chart').click();
    await expect(page.locator('.workspace.expanded')).toBeVisible({timeout:1600});
    await expect(page.locator('.readings')).toBeHidden();
    await button(page,'Acknowledge AIS').click({trial:true});
  }
});

test.describe('passage review',()=>{
  test.use({serviceWorkers:'block'});
  test('the full passage workspace scrolls and preserves the chart round trip',async({page})=>{
    const {reviewRoute}=await import('./route-picker');
    await portrait(page);
    await page.route('**/signalk/v2/api/resources/routes',r=>r.fulfill({json:{harbour:{
      name:'Approach',feature:{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[[-79.9,9.36],[-79.86,9.4]]}}
    }}}));
    await reviewRoute(page,'harbour');
    const sheet=page.getByRole('complementary',{name:'Passage planning'});
    await expect(sheet).toBeVisible();
    const canvas = page.locator('canvas.maplibregl-canvas');
    await expect(canvas).toBeHidden();
    await button(page,'View on chart').click();
    await expect(canvas).toBeVisible();
    await button(page,'Back to passage').click();
    await expect(canvas).toBeHidden();
    await sheet.evaluate(el=>el.scrollTop=el.scrollHeight);
    const strip=page.locator('footer .pointer-events-none');
    if(await strip.isVisible()){
      const bounds=(await sheet.boundingBox())!;
      const live=(await strip.boundingBox())!;
      expect(bounds.y+bounds.height<=live.y || bounds.x>=live.x+live.width || bounds.x+bounds.width<=live.x).toBe(true);
    }
    await expect(sheet).toBeInViewport({ratio:0.99,timeout:1800});
    await button(page,'Acknowledge AIS').click({trial:true});
  });
});
