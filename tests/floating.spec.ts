import {openRoutes} from './route-picker';
import { expect, test } from '@playwright/test';
import { fixedTraffic, showChartControls } from './capture';

test('one edge-to-edge surface and a stationary dock through a round trip', async ({ page, request }) => {
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('AIS danger', {exact:true})).toBeVisible();
  const canvas = await page.locator('.chart .maplibregl-canvas').elementHandle();
  const nav = page.getByRole('navigation', {name:'Helm'});
  const start = await nav.boundingBox();
  const button = (name:string) => page.getByRole('button', {name, exact:true});
  for (const screen of ['Chart', 'Routes', 'Weather', 'Boat', 'Weather']) {
    if (screen === 'Routes') await openRoutes(page);
    else if (screen !== 'Chart') await button('Open ' + screen).click();
    // Routes is a tool on Chart: keep the underlying page announced but
    // show only one selected destination in the dock.
    const active = nav.locator('[aria-current="page"]:not([data-underlay]), [aria-pressed="true"]');
    await expect(active).toHaveCount(1);
    await expect(active).toContainText(screen === 'Routes' ? 'More' : screen);
    await expect.poll(() => nav.locator('button').evaluateAll(buttons => {
      const selected = getComputedStyle(document.querySelector('header button[aria-pressed=true]')!).backgroundColor;
      return buttons.filter(b => getComputedStyle(b).backgroundColor === selected).length;
    })).toBe(1);
    const box = await nav.boundingBox();
    expect(Math.abs(start!.x-box!.x)+Math.abs(start!.y-box!.y)).toBeLessThan(2);
    expect(await canvas!.evaluate(el=>el.isConnected)).toBe(true);
    if (screen !== 'Boat') {
      await expect.poll(()=>canvas!.evaluate(el=>{
        const b=el.getBoundingClientRect();
        return Math.abs(innerWidth-b.width)+Math.abs(innerHeight-b.bottom);
      })).toBeLessThan(2);
      const own = page.locator('.ownship');
      await expect.poll(()=>own.evaluate(el=>{
        const b=el.getBoundingClientRect(), c=el.closest('.chart')!.getBoundingClientRect();
        return Math.hypot((b.left+b.right-c.left-c.right)/2,(b.top+b.bottom-c.top-c.bottom)/2);
      })).toBeLessThan(3);
    }
    await expect(page.getByText('AIS danger',{exact:true})).toBeInViewport();
    await button('Acknowledge AIS').click({trial:true,timeout:1800});
    await button('More').click({trial:true,timeout:1800});
    if (screen !== 'Boat') await button('Center on vessel').click({trial:true,timeout:1800});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
  }
  const time = page.getByLabel('Viewing time', {exact:true});
  await time.fill('6');
  await button('Open Weather').click();
  await expect(time).toHaveValue('6');
  await button('More').click();
  await expect(button('History')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(button('History')).toBeHidden();
  await expect(button('More')).toBeFocused();
});

test('the folded dock reveals live dials without pushing the chart away', async ({page,request})=>{
  await fixedTraffic(page,request,-79.9496,[
    {path:'environment.wind.speedTrue',value:8},
    {path:'environment.wind.directionTrue',value:Math.PI/2},
  ]);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const dock = page.locator('.chart-dock');
  await expect(dock).toBeVisible();
  const glance = page.getByRole('button',{name:/Live instruments/});
  const chart = page.locator('.chart');
  await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
  const before = await chart.boundingBox();
  await expect(glance).toBeVisible();
  await glance.click();
  const dials = page.getByRole('group',{name:'Live readings'});
  await expect(dials.getByRole('img',{name:/Wind from .* degrees true/})).toBeInViewport();
  await expect(dials).toContainText('Course');
  await expect(dials).toContainText('Heading');
  expect(await chart.boundingBox()).toEqual(before);
  await expect(page.getByRole('button',{name:'Show controls'})).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(dials).toHaveCount(0);
  await expect(glance).toBeFocused();
});

test('phone Boat prioritises bank readings and gives each time range a touch target', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button',{name:'Open Boat'}).click();
  await page.getByRole('button',{name:'House',exact:true}).click();
  const bank=page.locator('.bd-hero.large');
  await expect(bank).toBeVisible();
  expect((await bank.boundingBox())!.y).toBeLessThan(300);
  for(const option of await page.getByRole('group',{name:'History window'}).getByRole('button').all()) {
    const box=await option.boundingBox();
    expect(Math.min(box!.height,box!.width)).toBeGreaterThanOrEqual(44);
  }
});

test('Boat and Weather use the dock palette and keep space for readings', async ({page,request}) => {
  await fixedTraffic(page,request,-79.9496, [], true);
  await page.setViewportSize({width:1024,height:768});
  await page.goto('/');
  await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await btn('Open Boat').click();
  await btn('House').click();
  const screen=page.locator('.boat-screen');
  await expect(screen).toBeVisible();
  expect(await screen.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(2);
  const bar=await page.locator('.bd-head').boundingBox();
  const top=await page.locator('header').boundingBox();
  expect(bar!.x+bar!.width).toBeLessThan(top!.x);
  expect(Math.abs(bar!.y-top!.y)).toBeLessThan(3);
  await btn('Open Weather').click();
  await page.setViewportSize({width:390,height:844});
  await expect(btn('Forecast details')).toBeVisible();
  const colour=await page.locator('footer').evaluate(el=>getComputedStyle(el).backgroundColor);
  await expect(page.locator('.time-inspector .stamp')).toHaveCSS('background-color',colour);
  await btn('Forecast details').click();
  await expect(btn('Expand forecast')).toBeInViewport();
});

test('secondary screens keep the same dock and do not take over the chart', async ({page,request}) => {
  await fixedTraffic(page,request,-79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('AIS danger',{exact:true})).toBeVisible();
  const nav=page.getByRole('navigation',{name:'Helm'});
  const more=nav.getByRole('button',{name:'More',exact:true});
  const origin=await nav.boundingBox();
  const canvas=await page.locator('canvas.maplibregl-canvas').elementHandle();
  for(const name of ['Tides','Waypoints','Chart notes','History','Routes']) {
    await more.click();
    const menu=page.locator('.pages');
    await menu.getByRole('button',{name,exact:true}).click();
    await expect(menu).toBeHidden();
    await expect(more).toHaveAttribute('aria-current','page');
    await expect(page.getByRole('button',{name:'More',exact:true})).toBeInViewport();
    await expect(page.getByText('AIS danger',{exact:true})).toBeInViewport();
    expect(await nav.boundingBox()).toEqual(origin);
    if (name !== 'Routes') {
      await page.getByRole('button', {name:'Full chart',exact:true}).click();
      await page.getByRole('button', {name:'Details',exact:true}).click();
      expect(await nav.boundingBox()).toEqual(origin);
    }
    expect(await canvas!.evaluate(el=>el.isConnected)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBe(0);
  }
});

test('the waypoint caption stays on the phone and night chart buttons are dark', async ({page,request}) => {
  await fixedTraffic(page,request,-79.35);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.locator('.chart')).toHaveAttribute('data-ready','true');
  await expect(page.locator('.active-waypoint-flag')).toBeInViewport({ratio:1});
  await showChartControls(page);
  await page.getByRole('button',{name:'More',exact:true}).click();
  await page.getByRole('button',{name:'Night display'}).click();
  const dock=await page.locator('footer').evaluate(el=>getComputedStyle(el).backgroundColor);
  for(const control of ['.measure','.center','.maplibregl-ctrl-group button']) {
    await expect(page.locator(control).first()).toHaveCSS('background-color',dock);
  }
});
