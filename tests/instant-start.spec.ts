import { test } from './cache-browser';
import { expect } from '@playwright/test';
test.use({serviceWorkers:'block'});

test('reload paints the last local chart before a slow catalogue, then honours withdrawal', async ({page})=>{
  let hold=false, release!:()=>void;
  const waiting=new Promise<void>(resolve=>release=resolve);
  const chart={ name:'Test sonar', url:'/signalk/chart-tiles/test/{z}/{x}/{y}',format:'png'};
  await page.route('**/signalk/v2/api/resources/charts',async route=>{
    if(hold) await waiting;
    await route.fulfill({json:hold?{}:{test:chart}});
  });
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  await page.route('**/signalk/chart-tiles/test/**',r=>r.fulfill({contentType:'image/png',body:png}));
  await page.goto('/');
  await expect.poll(()=>page.evaluate(async()=> (await (await caches.open('paloma-chart-v1')).keys()).length)).toBeGreaterThan(0);
  hold=true;
  await page.addInitScript(()=>{
    const match=Cache.prototype.match;
    Cache.prototype.match=async function(...args){
      const hit=await match.apply(this,args);
      if(hit && String(args[0]).includes('/chart-tiles/test/')) document.documentElement.dataset.reused='true';
      return hit;
    };
  });
  try {
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(page.locator('html')).toHaveAttribute('data-reused','true',{timeout:2500});
  } finally {release()}
  const controls=page.getByRole('button',{name:'Show controls'});
  if(await controls.isVisible())await controls.click();
  await expect(page.locator('.chart-source')).toContainText('Position plot');
});
