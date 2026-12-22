import { test, expect } from '@playwright/test';
import { fixedTraffic, captureScreen, showChartControls } from './capture';

test.use({serviceWorkers:'block'});
test.beforeEach(async ({page, request}) => {
  await fixedTraffic(page, request, -79.9496, [], true);
});

test('switching from the chart rail to the phone dock keeps the same open layer menu', async ({page}) => {
  await page.setViewportSize({width:1024,height:768});
  await page.goto('/');
  await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
  await page.locator('.chart-source').click();
  const menu = page.getByRole('dialog',{name:'Chart layers'});
  const initial = await menu.elementHandle();
  await page.setViewportSize({width:320,height:568});
  await expect(menu.getByRole('button',{name:'Close chart layers'})).toBeInViewport();
  await expect(menu).toBeVisible();
  expect(await initial!.evaluate(el=>el.isConnected)).toBe(true);
  await expect(menu.getByRole('checkbox',{name:'AIS contacts on chart'})).toBeEnabled();
  await menu.getByRole('button',{name:'Close chart layers'}).click();
  await expect(page.locator('.chart-source')).toBeFocused();
});

test('source picker puts charts first and keeps the AIS band and full-size controls reachable', async ({page}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('AIS danger', {exact:true})).toBeVisible();
  const trigger = page.locator('.chart-source');
  await expect(trigger).toContainText('Colón');
  const canvas = await page.locator('canvas.maplibregl-canvas').elementHandle();
  await trigger.click();
  const list = page.locator('.source-list');
  await expect(list).toBeVisible();
  await captureScreen(page,'source-'+info.project.name);
  const panel=(await list.boundingBox())!;
  expect(panel.y+panel.height).toEqual(page.viewportSize()!.height);
  expect(panel.x + panel.width).toBeCloseTo(page.viewportSize()!.width,0);
  const firstChoice = list.locator('button[aria-pressed],input[type=checkbox]').first();
  await expect(firstChoice).toHaveAccessibleName('Open Waters');
  await expect(list.locator('button[aria-pressed=true]')).toHaveText(/Colón/);
  const close = page.getByRole('button',{name:'Close chart layers'});
  await expect(close).toBeInViewport({ratio:1});
  await expect(page.getByRole('button',{name:'Acknowledge AIS'})).toBeInViewport({ratio:1});
  await page.getByRole('button',{name:'Acknowledge AIS'}).click({trial:true});
  const overlays = list.getByRole('group',{name:'Chart overlays'});
  for(const row of await overlays.locator('label').all()) {
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await overlays.getByText('AIS range rings',{exact:true}).click();
  await expect(overlays.getByRole('checkbox',{name:'AIS range rings'})).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.locator('.map-caption')).toContainText('AIS range rings');
  await trigger.click();
  await list.getByRole('button',{name:'General coastline',exact:true}).click();
  await expect(trigger).toContainText('Position plot');
  await expect(list).toBeVisible();
  await close.click();
  await expect(list).toHaveCount(0);
  await trigger.click();
  await list.getByRole('button',{name:'Colón · Coastal overview',exact:true}).click();
  await expect(trigger).toContainText('Colón');
  expect(await canvas!.evaluate(el=>el===document.querySelector('canvas.maplibregl-canvas'))).toBe(true);
});

test('long chart catalogue leaves a fixed exit and usable overlays through rotation at night', async ({page}, info) => {
  await page.route('**/signalk/v2/api/resources/charts', r=>r.fulfill({json:Object.fromEntries(Array.from({length:14},(_,i)=>['test-'+i,{
    name:'Coastal survey · '+(i+1)+' · '+'LongName'.repeat(6),format:'png',url:'/signalk/chart-tiles/test-'+i+'/{z}/{x}/{y}'
  }]))}));
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'More',exact:true}).click();
  await page.getByRole('button',{name:'Night display'}).click();
  await page.keyboard.press('Escape');
  await page.locator('.chart-source').click();
  const list = page.locator('.source-list');
  await expect(list).toContainText('Coastal survey · 14');
  const exit = list.getByRole('button',{name:'Close chart layers'});
  const active = list.locator('button[aria-pressed=true]');
  await expect(active).toHaveAccessibleName('General coastline');
  await active.scrollIntoViewIfNeeded();
  await expect(active).toBeInViewport({ratio:1,timeout:1600});
  await list.getByRole('button',{name:'Jump to overlays'}).click();
  await expect(list.getByRole('checkbox',{name:/course predictor/})).toBeInViewport({ratio:1});
  const last = list.getByRole('checkbox',{name:'Upwind laylines'});
  for (const [width,height] of [[320,568],[568,320],[320,350],[390,844]]) {
    await page.setViewportSize({width,height});
    await last.scrollIntoViewIfNeeded();
    await captureScreen(page,`source-${width}-${height}-${info.project.name}`);
    await expect(exit).toBeInViewport({ratio:1,timeout:1500});
    await expect(list).toBeInViewport({ratio:0.99});
    expect(await list.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await last.click({trial:true});
    await exit.click({trial:true});
    await page.getByRole('button',{name:'Acknowledge AIS'}).click({trial:true});
  }
  await last.check();
  await expect(list.getByLabel('Target wind angle')).toBeEnabled();
  await exit.click();
  await expect(list).toHaveCount(0);
});

test('opening during discovery keeps the picker open and the chosen overlay intact', async ({page}) => {
  let release!: () => void;
  const ready = new Promise<void>(resolve => release = resolve);
  await page.route('**/signalk/v2/api/resources/charts', async route => {
    await ready;
    await route.continue();
  });
  try {
    await page.goto('/', {waitUntil:'domcontentloaded'});
    await showChartControls(page);
    await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
    await page.locator('.chart-source').click();
    const list = page.locator('.source-list');
    await expect(list).toContainText('Loading local charts');
    const rings = list.getByRole('checkbox',{name:'AIS range rings'});
    await rings.check();
    release();
    await expect(page.locator('.chart-source')).toContainText('Colón');
    await expect(list).toContainText('Colón',{timeout:1400});
    await expect(rings).toBeChecked();
  } finally { release(); }
});
test('saved Chartforge becomes an overlay and keeps its base and marks across reload', async ({page}) => {
  const id = 'chartforge:panama.pmtiles';
  await page.addInitScript(value=>{
    if (!sessionStorage.getItem('seed')) {
      localStorage.setItem('paloma-chart:/',value);
      sessionStorage.setItem('seed','yes');
    }
  },id);
  await page.route('**/chartforge.json',r=>r.fulfill({json:[
    {name:'Panama v9',file:'panama.pmtiles'},
    {name:'Duplicate',file:'panama.pmtiles'},
    {name:'External',file:'https://other.invalid/x.pmtiles'},
  ]}));
  let vectorRequests = 0;
  await page.route('**/panama.pmtiles',r=>{vectorRequests++;return r.fulfill({status:404})});
  let requests = 0;
  await page.route('https://tiles.openwaters.io/**',r=>{
    requests++;
    return r.fulfill({status:503,headers:{'access-control-allow-origin':'*'}});
  });
  await page.goto('/');
  await showChartControls(page);
  const trigger = page.locator('.chart-source');
  const picker = page.getByRole('dialog',{name:'Chart layers'});
  const pm = picker.getByRole('checkbox',{name:'Panama v9'});
  const marks = picker.getByRole('checkbox',{name:'OpenSeaMap seamarks'});
  const base = picker.getByRole('button',{name:'Open Waters',exact:true});
  await trigger.click();
  await expect(pm).toBeChecked();
  await expect(picker.getByRole('group',{name:'Base chart'})).not.toContainText('Panama v9');
  await expect(picker).not.toContainText(/External|Duplicate/);
  await expect.poll(()=>vectorRequests).toBeGreaterThan(0);
  expect(requests).toBe(0);
  const camera = await page.locator('.chart').first().getAttribute('data-camera');
  await base.click();
  await marks.check();
  await expect(base).toHaveAttribute('aria-pressed','true');
  await expect(pm).toBeChecked();
  await expect(picker).toContainText('Open Waters unavailable');
  await picker.getByRole('button',{name:'Close chart layers'}).click();
  await expect(page.locator('.chart').first()).toHaveAttribute('data-camera',camera!);
  await page.reload();
  await showChartControls(page);
  await expect(trigger).toContainText('Open Waters');
  await trigger.click();
  await expect(pm).toBeChecked();
  await expect(marks).toBeChecked();
  await pm.uncheck();
  await expect(marks).toBeChecked();
  await expect(base).toHaveAttribute('aria-pressed','true');
  await picker.getByRole('button',{name:'General coastline'}).click();
  await expect(marks).toBeChecked();
  await marks.uncheck();
  await expect(picker).not.toContainText('Open Waters unavailable');
});
