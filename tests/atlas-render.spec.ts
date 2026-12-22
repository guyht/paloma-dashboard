import { expect, test } from '@playwright/test';
import { rolldown } from 'rolldown';
import { resolve } from 'node:path';
import type { Map as Chart } from 'maplibre-gl';
import type { Layer } from '../src/weather';

declare global {
  interface Window {
    atlas: typeof import('../src/weather') & typeof import('../src/weather-flow') &
      typeof import('../src/isobars') & typeof import('../src/weather-coast');
  }
}
// Exercise the real renderer on a controlled chart projection and forecast, without a provider.
let script: string;
test.beforeAll(async () => {
  const bundle = await rolldown({ input: 'fixture', plugins: [{
    name: 'renderer-fixture', resolveId(id) { if (id === 'fixture') return '\0fixture'; },
    load(id) { if (id === '\0fixture') return ['weather', 'weather-flow', 'weather-coast', 'isobars']
      .map(name => `export * from ${JSON.stringify(resolve('src', name + '.ts'))}`).join('\n'); },
  }] });
  try { script = (await bundle.generate({format: 'iife', name: 'atlas'})).output[0].code; }
  finally { await bundle.close(); }
});
test.beforeEach(async ({ page }) => {
  await page.setContent('<meta name="viewport" content="width=device-width"><style>*{margin:0} body{background:#235966} #map{position:relative;width:360px;height:300px} #map>canvas{width:100%;height:100%}</style><div id="map"><canvas></canvas></div>');
  await page.addScriptTag({content: script});
});

test('rain leaves dry cells clear and shows wet land',async({page})=>{
  const alpha=await page.evaluate(async()=>{
    const coast=new window.atlas.WeatherCoast({type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[[[-2,-2],[2,-2],[2,2],[-2,2],[-2,-2]]]}});
    const img=new Image(); img.src=window.atlas.fieldImage({bounds:[-1,-1,1,1],width:2,height:2,frames:[]},{values:[0,.3,0,.3]},'precip',false,coast).image;
    await img.decode(); const c=document.createElement('canvas').getContext('2d')!;c.drawImage(img,0,0,100,100);
    return [0,44,99].map(x=>c.getImageData(x,50,1,1).data[3]);
  });expect(alpha[0]).toBe(0);expect(alpha[1]).toBe(0);expect(alpha[2]).toBeGreaterThan(120);
});
for (const current of [false, true]) test(`${current ? 'current' : 'wind'} streaks retain dense, fine coverage at regional and close scale`, async ({ page }, info) => {
  const density = await page.evaluate(async (current) => {
    const layer: Layer = {bounds:[-2,-2,2,2],width:3,height:3,frames:[]};
    const grid = { values: Array(9).fill(current ? 1.3 : 14), north: Array(9).fill(0) };
    const base = document.querySelector('canvas')!;
    const readings = [];
    for (const span of [3,.015]) {
      const map = {getCanvas:()=>base, getBearing:()=>0, isMoving:()=>false, on(){}, off(){},
        project: ([lon,lat]:number[]) => ({x:180+lon*360/span,y:150-lat*300/span}),
        unproject: ([x,y]:number[])=>{ const lng=(x-180)*span/360, lat=(150-y)*span/300;
          return {lng,lat,wrap(){return this;},toArray(){return [lng,lat];}}; },
      } as unknown as Chart;
      const stop = window.atlas.drawWeatherFlow(map,current,layer,grid);
      await new Promise(resolve=>setTimeout(resolve,650));
      const c = base.nextElementSibling as HTMLCanvasElement;
      const {data} = c.getContext('2d')!.getImageData(0,0,c.width,c.height);
      let occupied = 0;
      // Horizontal crossings count streaks, not strokes/line widths or filled pixels.
      for(let y=0;y<c.height;y++) for(let x=1;x<c.width;x++){
        const i=(y*c.width+x)*4+3;
        if(data[i]>75 && data[i-4]<=75) occupied++;
      }
      readings.push(occupied / (c.height / 300));
      if(span===3) stop?.();
    }
    return readings;
  }, current);
  for(const count of density) expect(count).toBeGreaterThan(320);
  await page.locator('#map').screenshot({path: info.outputPath('streamlets.png')});
});
