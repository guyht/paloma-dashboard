import { expect, test } from '@playwright/test';
import { captureScreen, fixedTraffic, showChartControls } from './capture';
import type { Destination } from '../src/helm-pages';

// Explicit coverage ledger: if a destination is added to Pages, this walk must grow with it.
const surfaces: Record<Destination, string> = {
  Chart: '[aria-label="Vessel position map"]',
  Weather: '.stamp',
  Traffic: '[aria-label="AIS traffic"]',
  Routes: '[aria-label="Route editor"]',
  Tides: '[aria-label="Tide predictions"]',
  Waypoints: '[aria-label="Waypoint details"]',
  'Chart notes': '[aria-label="Chart notes"]',
  History: '[aria-label="Recorded tracks"] .time-inspector',
  Boat: '[aria-label="Boat information"]',
  Energy: '.system-panel[aria-label="Energy"]',
  Vessel: '[aria-label="Vessel systems"]',
};

test('every Pages destination opens, retains the chart and leaves the safety band actionable', async ({page, request}, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.name));
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  const map = await page.locator('canvas.maplibregl-canvas').elementHandle();
  const btn = (name: string) => page.getByRole('button', {name, exact: true});
  const menu = page.getByRole('dialog', {name: 'Dashboard pages'});
  const go = async (name: Destination) => {
    await btn('More').click();
    await menu.getByRole('button', {name, exact: true}).click();
    await expect(menu).toHaveCount(0);
    const surface = page.locator(surfaces[name]).first();
    await expect(surface).toBeVisible();
    await btn('Acknowledge AIS').click({trial: true});
    expect(await map!.evaluate(el => el.isConnected)).toBe(true);
    await expect(surface).toBeInViewport({ratio: .01});
    const bounds = await surface.evaluate(el => {
      const {width, height} = el.getBoundingClientRect();
      return {width, height};
    });
    const viewport = page.viewportSize()!;
    console.log('WALK', info.project.name, name, 'surface area', Math.round(100 * bounds.width * bounds.height / (viewport.width * viewport.height)));
    await captureScreen(page, `page-${name.toLowerCase().replaceAll(' ', '-')}-${info.project.name}`);
  };
  await btn('More').click();
  await expect(menu.locator('button[aria-pressed]')).toHaveCount(Object.keys(surfaces).length);
  await btn('Close pages').click();
  for (const name of ['Vessel','Energy','Boat','Tides','Waypoints','Chart notes','History','Routes','Traffic','Chart'] as const) {
    await go(name);
    if (name === 'Vessel') {
      for (const view of ['Sensors','Alerts','Systems']) {
        const tab = page.getByRole('tab', {name:view, exact:true});
        await tab.click(); await expect(tab).toHaveAttribute('aria-selected','true');
      }
    }
  }
  await showChartControls(page);
  await go('Weather');
  await btn('Forecast details').click();
  await expect(page.locator('.forecast-body')).toBeVisible();
  await btn('Pages').click();
  await menu.getByRole('button',{name:'Chart',exact:true}).click();
  await expect(page.locator(surfaces.Chart)).toBeVisible();
  expect(errors).toEqual([]);
});
