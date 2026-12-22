import {expect, test} from '@playwright/test';
import {fixedTraffic, showChartControls} from './capture';

test.use({serviceWorkers:'block'});
test('anchor watch reflects provider changes without offering or sending commands', async ({page,request}) => {
  await fixedTraffic(page, request, -79.9496, [], true);
  let armed = true;
  let alarm = false;
  let distance = 20;
  const writes:string[] = [];
  page.on('request', r => {
    if (!['GET','HEAD'].includes(r.method()) && r.url().includes('anchor')) writes.push(r.method());
  });
  await page.route('**/hoekens-anchor-alarm/sessions', r=>r.fulfill({json:{sessions:armed?[{id:'observed-anchor',droppedAt:new Date(Date.now()-60000).toISOString()}]:[]}}));
  await page.route('**/vessels/self/navigation/anchor',r=>r.fulfill({json:{
    state:{value:armed?'on':'off',$source:'hoekens-anchor-alarm'},
    position:{value:{longitude:-79.951,latitude:9.38}},
    watchZone:{value:{type:'circle',radius:45}},
    currentRadius:{value:distance,timestamp:new Date().toISOString()}
  }}));
  await page.route('**/notifications/navigation/anchor', r=>alarm
    ? r.fulfill({json:{$source:'hoekens-anchor-alarm',value:{state:'alarm',message:'External anchor alarm'}}})
    : r.fulfill({status:404}));
  await page.goto('/');
  await showChartControls(page);
  const watch = page.getByRole('region',{name:'Anchor watch',exact:true});
  await expect(watch).toContainText('Watch armed');
  await expect(page.getByRole('navigation',{name:'Workspace',exact:true})).toHaveCount(0);
  await expect(watch.getByRole('button',{name:/arm|drop|raise|radius|alert|acknowledge/i})).toHaveCount(0);
  distance=70;
  await expect(watch.getByRole('alert')).toContainText('Outside watch radius',{timeout:12000});
  distance=20;
  alarm=true;
  await expect(watch.getByRole('alert')).toHaveText('External anchor alarm',{timeout:12000});
  armed=false;
  await expect(watch.getByText('Anchor watch off',{exact:true})).toBeVisible({timeout:12000});
  expect(writes).toEqual([]);
});
