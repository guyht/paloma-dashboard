import {openRoutes} from './route-picker';
import {test, expect} from '@playwright/test';
import {captureScreen, fixedTraffic, showChartControls} from './capture';

test('Routes and AIS Traffic open full workspaces instead of chart panes', async ({page, request}, info) => {
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  const warning = page.getByRole('button', {name:'Acknowledge AIS', exact:true});
  await expect(warning).toBeInViewport();
  const canvas = page.locator('canvas.maplibregl-canvas');
  const original = await canvas.elementHandle();
  const chart = page.getByRole('button', {name:'Open Chart',exact:true});
  for (const [trigger, title] of [['Routes','Route editor'],[/^AIS\b/,'AIS traffic']] as const) {
    if (trigger === 'Routes') await openRoutes(page);
    else await page.getByRole('navigation', {name:'Helm'}).getByRole('button',{name:trigger}).click();
    const surface = page.getByRole('complementary',{name:title,exact:true});
    await expect(surface).toBeVisible();
    await expect(canvas).toBeHidden();
    await expect(surface.getByRole('button', {name:'Expand panel'})).toHaveCount(0);
    await expect(surface).toHaveCSS('opacity', '1');
    const bounds = (await surface.boundingBox())!;
    const workspace = (await page.locator('.workspace.workspace-page').boundingBox())!;
    expect(bounds.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 16);
    expect(bounds.height).toBeGreaterThanOrEqual(workspace.height - 16);
    await warning.click({trial:true});
    await captureScreen(page, title.toLowerCase().replaceAll(' ','-')+'-full-'+info.project.name);
    await chart.click();
    await expect(surface).toHaveCount(0);
    await expect(canvas).toBeVisible();
    expect(await canvas.evaluate((el, first)=>el===first,original)).toBe(true);
    await showChartControls(page);
  }
});

test('route and traffic workspaces keep a reachable exit on a short screen', async ({page,request}) => {
  await page.setViewportSize({width:320,height:350});
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  const navigation = page.getByRole('navigation',{name:'Helm'});
  for (const [trigger,title,exit] of [
    ['Routes','Route editor','Done'],[/^AIS\b/,'AIS traffic','Back to chart'],
  ] as const) {
    if (trigger === 'Routes') await openRoutes(page);
    else await navigation.getByRole('button',{name:trigger}).click();
    const panel = page.getByRole('complementary',{name:title,exact:true});
    const close = panel.getByRole('button',{name:exit,exact:true});
    await expect(close).toBeInViewport({ratio:1});
    await panel.evaluate(el => el.scrollTop=el.scrollHeight);
    await close.click({trial:true});
    await page.getByRole('button',{name:'Acknowledge AIS',exact:true}).click({trial:true});
    await close.click();
    await expect(panel).toHaveCount(0);
    await showChartControls(page);
  }
});
