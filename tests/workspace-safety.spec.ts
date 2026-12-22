import {openRoutes} from './route-picker';
import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
import { showChartControls, waitForChart } from './capture';

test.use({serviceWorkers:'block'});

async function watchAndTraffic(page: Page, request: APIRequestContext) {
  const own = await (await request.get('/signalk/v1/api/self')).json();
  let danger = false;
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    const send = () => {
      const positions = [[own,-79.95], ...(danger ? [['vessels.launch',-79.9496]] : [])];
      for (const [context,longitude] of positions) socket.send(JSON.stringify({context,updates:[{
        timestamp:new Date().toISOString(),values:[
          {path:'name',value:context===own?'Test boat':'Test launch'},
          {path:'navigation.position',value:{longitude,latitude:9.38}},
          {path:'navigation.speedOverGround',value:0},{path:'navigation.courseOverGroundTrue',value:0},
        ],
      }]}));
    };
    send();
    const timer = setInterval(send,300);
    socket.onClose(() => clearInterval(timer));
    page.once('close', () => clearInterval(timer));
  });
  await page.route('**/hoekens-anchor-alarm/sessions', r => r.fulfill({json:{sessions:[{id:'watch',droppedAt:new Date(Date.now()-60000).toISOString()}]}}));
  await page.route('**/vessels/self/navigation/anchor', r => r.fulfill({json:{
    state:{value:'on',$source:'hoekens-anchor-alarm'}, position:{value:{longitude:-79.951,latitude:9.38}},
    watchZone:{value:{type:'circle',radius:45}}, currentRadius:{value:20,timestamp:new Date().toISOString()},
  }}));
  await page.route('**/notifications/navigation/anchor', r => r.fulfill({status:404}));
  await page.goto('/');
  await waitForChart(page);
  await expect(page.getByText('Watch armed',{exact:true})).toBeVisible();
  return () => { danger = true; };
}

for (const surface of ['Chart location','Distance history']) {
  test(`a late AIS danger stays visible and actionable over ${surface}`,async ({page,request}) => {
    await page.setViewportSize({width:320,height:390});
    const inject = await watchAndTraffic(page, request);
    const safety = page.locator('.helm-safety');
    const watch = page.getByRole('region',{name:'Anchor watch',exact:true});
    const map = page.locator('canvas.maplibregl-canvas');
    const content = surface==='Chart location' ? page.getByRole('dialog',{name:surface,exact:true}) : watch.locator('.watch-history-panel');
    if (surface==='Distance history') await watch.getByText(surface,{exact:true}).click();
    else {
      const area = (await page.locator('.chart .canvas').boundingBox())!;
      const point = {pointerType:'touch',isPrimary:true,clientX:area.x+area.width*.57,clientY:area.y+15};
      await map.dispatchEvent('pointerdown',point);
      await expect(content).toBeVisible();
      await map.dispatchEvent('pointerup',point);
    }
    await expect(content).toBeVisible();
    inject();
    const inspect = page.getByRole('region',{name:'AIS advisory'}).getByRole('button',{name:'Test launch',exact:true});
    const acknowledge = page.getByRole('button',{name:'Acknowledge AIS',exact:true});
    await expect(inspect).toBeVisible();
    await expect.poll(async () => {
      const a = await safety.boundingBox(), b = await content.boundingBox();
      return a && b ? b.y-(a.y+a.height) : -1;
    }).toBeGreaterThanOrEqual(0);
    await inspect.click({trial:true});
    await acknowledge.click({trial:true});
  });
}

test('route Details ends measurement before the next chart edit',async ({page}) => {
  await page.goto('/');
  await showChartControls(page);
  const button = (name:string) => page.getByRole('button',{name,exact:true});
  await openRoutes(page);
  await button('Edit on chart').click();
  const canvas = page.locator('.chart .canvas');
  const box = (await canvas.boundingBox())!;
  await canvas.click({position:{x:box.width*.68,y:box.height*.32}});
  await expect(page.getByRole('button',{name:'Route point 1',exact:true})).toBeVisible();
  const measure = button('Measure distance and bearing');
  await measure.click();
  await expect(measure).toHaveAttribute('aria-pressed','true');
  await button('Route details').click();
  await button('Edit on chart').click();
  await expect(measure).toHaveAttribute('aria-pressed','false');
  await expect(page.getByRole('button',{name:'Route point 1',exact:true})).toBeVisible();
});
