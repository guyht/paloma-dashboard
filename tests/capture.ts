import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export async function fixedTraffic(page: Page, request: APIRequestContext, launchLongitude: number, readings: {path:string;value:number}[] = [], keepFresh = false) {
  const own = await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    const send = () => {
      for (const [id,longitude] of [[own,-79.95],['vessels.launch',launchLongitude]] as const) {
        socket.send(JSON.stringify({context:id,updates:[{timestamp:new Date().toISOString(),values:[
          {path:'name',value:'Test launch'}, {path:'navigation.position',value:{longitude,latitude:9.38}},
          // The fixture launch is inbound. A stationary neighbour no longer triggers a marina alert.
          {path:'navigation.speedOverGround',value:id===own ? 0 : 1},
          {path:'navigation.courseOverGroundTrue',value:id===own ? 0 : launchLongitude < -79.95 ? Math.PI/2 : Math.PI*1.5},
          ...(id === own ? readings : []),
        ]}]}));
      }
    };
    send();
    if (keepFresh) {
      // A long navigation round trip must not age a stationary fix into an
      // unavailable assessment. Leave one-shot and stale-fix cases untouched.
      const timer = setInterval(send, 2500);
      socket.onClose(() => clearInterval(timer));
      page.once('close', () => clearInterval(timer));
    }
  });
}

export async function waitForChart(page: Page) {
  await expect(page.locator('.chart')).toHaveAttribute('data-ready', 'true', {
    timeout: 25000,
  });
}

export async function showChartControls(page: Page, { clockPaused = false } = {}) {
  // A paused requestAnimationFrame cannot paint the map. The dock and
  // page picker are interactive before that first frame.
  if (!clockPaused) await waitForChart(page);
  else await page.locator('.chart-dock, footer').first().waitFor({state:'attached'});
  const show = page.getByRole('button', { name: 'Show controls', exact: true });
  if (await show.isVisible()) await show.click();
}

export async function captureChart(page: Page, name: string) {
  const directory = process.env.HELM_EVIDENCE;
  if (!directory) return;
  await waitForChart(page);
  await captureScreen(page, name);
}

export async function captureScreen(page: Page, name: string) {
  const directory = process.env.HELM_EVIDENCE;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  const path = join(directory, name + '.png');
  await page.screenshot({ path });
  await test.info().attach(name, { path, contentType: 'image/png' });
}
