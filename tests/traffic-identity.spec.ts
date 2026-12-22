import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

test('read one vessel identity on selection and keep streamed navigation authoritative', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const mmsi = '123456788';
  const context = 'vessels.urn:mrn:imo:mmsi:' + mmsi;
  const time = new Date();
  let requestCount = 0;
  let wholeFleetCount = 0;
  let sendVessel!: (values: { path: string; value: unknown }[]) => void;
  await page.clock.setFixedTime(time);
  await page.route(/\/signalk\/v1\/api\/vessels$/, async route => {
    wholeFleetCount++;
    await route.fulfill({ json: {} });
  });
  await page.route(url => decodeURIComponent(url.pathname) === '/signalk/v1/api/vessels/' + context.slice(8), async route => {
    requestCount++;
    await route.fulfill({ json: {
      name: 'Harbour ferry',
      communication: { callsignVhf: { value: 'HARB7' } },
      design: { aisShipType: { value: { name: 'Passenger' } }, length: { value: { overall: 89 } } },
      sensors: { ais: { class: { value: 'A' } } },
      navigation: {
        position: { value: { longitude: 0, latitude: 0 }, timestamp: time.toISOString() },
        speedOverGround: { value: 50, timestamp: time.toISOString() },
      },
    } });
  });
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    function send(id: string, values: { path: string; value: unknown }[]) {
      socket.send(JSON.stringify({ context: id, updates: [{ timestamp: time.toISOString(), values }] }));
    }
    send(vessel, [{ path: 'navigation.position', value: { longitude: -79.95, latitude: 9.38 } }]);
    sendVessel = values => send(context, values);
    sendVessel([
      { path: 'navigation.position', value: { longitude: -79.94, latitude: 9.39 } },
      { path: 'navigation.speedOverGround', value: 2.5 },
      { path: 'navigation.courseOverGroundTrue', value: 0 },
    ]);
  });
  await page.goto('/');
  await showChartControls(page);
  const toggle = page.locator('.traffic-toggle');
  await toggle.click();
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  const rows = panel.getByRole('group', { name: 'Reported contacts' });
  const anonymous = rows.getByRole('button', { name: new RegExp(mmsi) });
  await expect(anonymous).toBeVisible();
  expect(requestCount).toBe(0);
  await anonymous.click();
  await expect(panel.getByRole('heading', { name: 'Harbour ferry' })).toBeVisible();
  await expect(panel.getByText(/Passenger.*HARB7/)).toBeVisible();
  await expect(panel.getByText('89.0 m', { exact: true })).toBeVisible();
  const speed = panel.getByText('Speed', { exact: true }).locator('..').locator('dd');
  await expect(speed).toHaveText('4.9 kn');
  expect(requestCount).toBe(1);
  await captureChart(page, 'ais-static-identity-' + info.project.name);
  sendVessel([{ path: 'name', value: 'Live ferry' }, { path: 'communication.callsignVhf', value: null }]);
  await expect(panel.getByRole('heading', { name: 'Live ferry' })).toBeVisible();
  await expect(panel.getByText(/HARB7/)).toHaveCount(0);
  await rows.getByRole('button', { name: /Live ferry/ }).click();
  await expect(panel.getByText('89.0 m', { exact: true })).toBeVisible();
  expect(requestCount).toBe(1);
  expect(wholeFleetCount).toBe(0);
});
