import { expect, test } from '@playwright/test';
import { showChartControls } from './capture';

test('subscribe to the instrument and traffic paths consumed by the dashboard', async ({ page, request }) => {
  const self = await (await request.get('/signalk/v1/api/self')).json();
  const subscriptions: { context: string; subscribe: { path: string }[] }[] = [];
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    const incoming = socket.connectToServer();
    socket.onMessage(message => {
      if (typeof message === 'string') subscriptions.push(JSON.parse(message));
      incoming.send(message);
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await expect(page.getByText('Signal K · Connected', { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.traffic-marker')).not.toHaveCount(0, { timeout: 15000 });
  expect(subscriptions.map(message => message.context)).toEqual([self, 'vessels.*']);
  const [own, traffic] = subscriptions.map(message => message.subscribe.map(item => item.path));
  expect(own).toEqual(expect.arrayContaining(['environment.depth.belowKeel', 'electrical.solar.*.power']));
  expect(traffic).toEqual(expect.arrayContaining(['navigation.position', 'navigation.headingTrue', 'navigation.speedOverGround']));
  expect(traffic).not.toContain('*');
  expect(traffic).not.toContain('environment.depth.belowKeel');
});
