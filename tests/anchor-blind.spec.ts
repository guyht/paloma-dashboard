import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';

test('escalate an armed watch on prolonged GPS or data loss and on disconnect', async ({ page, request }, info) => {
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const start = Date.now();
  let clock = start;
  let providerAvailable = true;
  let connected = true;
  const position = { longitude: -79.95, latitude: 9.38 };
  let sendFix!: (value: typeof position | null) => void;
  let closeStream!: () => Promise<void>;
  await page.clock.setFixedTime(new Date(start));
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: [{ id: 'blind-watch', droppedAt: new Date(start - 60000).toISOString() }] },
  }));
  await page.route('**/vessels/self/navigation/anchor', route => providerAvailable ? route.fulfill({
    json: {
      state: { value: 'on', $source: 'hoekens-anchor-alarm' },
      position: { value: { longitude: -79.951, latitude: 9.38 } },
      watchZone: { value: { type: 'circle', radius: 45 } },
      currentRadius: { value: 23, timestamp: new Date(clock).toISOString() },
    },
  }) : route.fulfill({ status: 503 }));
  await page.route('**/notifications/navigation/anchor', route => route.fulfill({ status: 404 }));
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    if (!connected) return socket.close();
    closeStream = () => socket.close();
    sendFix = value => socket.send(JSON.stringify({
      context: vessel,
      updates: [{
        timestamp: new Date(clock).toISOString(),
        values: [{ path: 'navigation.position', value }],
      }],
    }));
    sendFix(position);
  });
  await page.goto('/');
  await waitForChart(page);
  const watch = page.getByRole('region', { name: 'Anchor watch' });
  await expect(watch.getByText('Watch armed', { exact: true })).toBeVisible();
  sendFix(null);
  await expect(watch.getByText('No position', { exact: true })).toBeVisible();
  await expect(watch.getByRole('alert')).toHaveCount(0);
  clock = start + 45000;
  await page.clock.setFixedTime(new Date(clock));
  await expect(watch.getByRole('alert')).toHaveText('Watch blind · No position');
  await expect(watch.getByText('FROM ANCHOR').locator('..')).toContainText('— m');
  await captureChart(page, 'anchor-watch-blind-' + info.project.name);
  await watch.getByRole('button', { name: 'Acknowledge here' }).click();
  await expect(watch.getByRole('button', { name: 'Acknowledged here' })).toBeDisabled();
  await expect(watch.getByRole('alert')).toBeVisible();

  sendFix(position);
  await expect(watch.getByText('Watch armed', { exact: true })).toBeVisible();
  await expect(watch.getByRole('alert')).toHaveCount(0);
  await expect(watch.getByRole('button', { name: 'Acknowledged here' })).toHaveCount(0);

  providerAvailable = false;
  await expect(watch.getByText('Watch status unavailable')).toBeVisible();
  await expect(watch.getByRole('alert')).toHaveCount(0);
  clock += 45000;
  await page.clock.setFixedTime(new Date(clock));
  sendFix(position);
  await expect(watch.getByRole('alert')).toHaveText('Watch blind · Watch data unavailable');

  connected = false;
  await closeStream();
  await expect(watch.getByRole('alert')).toHaveText('Watch blind · Signal K disconnected');
});
