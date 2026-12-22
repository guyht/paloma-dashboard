import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

test('hide chart AIS marks without hiding reports or disabling their alerts', async ({ page, request }, info) => {
  const own = await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    const timestamp = new Date().toISOString();
    for (const [id, longitude] of [[own, -79.95], ['vessels.nearby-launch', -79.9512]] as const) {
      socket.send(JSON.stringify({ context: id, updates: [{ timestamp, values: [
        { path: 'name', value: 'Watch launch' },
        { path: 'navigation.position', value: { longitude, latitude: 9.38 } },
        { path: 'navigation.speedOverGround', value: 0 },
        { path: 'navigation.courseOverGroundTrue', value: 0 },
      ] }] }));
    }
  });
  await page.goto('/');
  await showChartControls(page);
  const chart = page.getByRole('region', { name: 'Vessel position map' });
  const target = chart.locator('.traffic-marker');
  await expect(target).not.toHaveCount(0);
  const sources = chart.getByRole('button', { name: /Chart sources$/ });
  const checkbox = page.getByRole('dialog', {name:'Chart layers'}).getByRole('checkbox', { name: 'AIS contacts on chart' });
  await sources.click();
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  await expect(target).toHaveCount(0);
  await expect(chart).toHaveAttribute('data-visible-vectors', '0');
  await expect(page.getByText('AIS danger', { exact: true })).toBeVisible();
  await page.getByRole('button', {name:'Close chart layers'}).click();
  await page.locator('.traffic-toggle').click();
  const traffic = page.getByRole('complementary', { name: 'AIS traffic' });
  const reported = traffic.getByRole('group', { name: 'Reported contacts' }).getByRole('button').first();
  await expect(reported).toBeVisible();
  await reported.click();
  await expect(traffic.getByRole('heading', { level: 2 })).toBeVisible();
  await expect(chart.locator('.selected-contact-label')).toHaveCount(0);
  await captureChart(page, 'ais-chart-layer-hidden-' + info.project.name);
  await page.reload();
  await showChartControls(page);
  // Hidden marks must not suppress warnings on reload. Let the warning settle before aiming.
  await expect(page.getByText('AIS danger', {exact:true})).toBeInViewport();
  await sources.click();
  await expect(checkbox).not.toBeChecked();
  await checkbox.check();
  await expect(target).not.toHaveCount(0);
});
