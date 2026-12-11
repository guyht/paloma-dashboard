import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';

test('notify and vibrate for critical incidents after opt-in, then dismiss on acknowledgement', async ({ page, request }, info) => {
  await page.addInitScript(() => {
    class NotificationProbe {
      static permission = 'default';
      static async requestPermission() {
        document.body.dataset.permissionRequested = 'true';
        NotificationProbe.permission = 'granted';
        return NotificationProbe.permission;
      }
    }
    Object.defineProperty(window, 'Notification', { value: NotificationProbe });
    Object.defineProperty(navigator, 'vibrate', { value: (pattern: number | number[]) => {
      document.body.dataset.vibration = String(pattern);
      return true;
    } });
    const seen = new Set<string>();
    Object.defineProperty(navigator.serviceWorker, 'getRegistration', { value: async () => ({
      active: true,
      async showNotification(title: string, options: NotificationOptions) {
        seen.add(options.tag!);
        document.body.dataset.notices = String(seen.size);
        document.body.dataset.notice = title + ' / ' + options.body;
      },
      async getNotifications(filter: GetNotificationOptions) {
        return seen.has(filter.tag!) ? [{ close() { document.body.dataset.noticeDismissed = 'true'; } }] : [];
      },
    }) });
  });

  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const droppedAt = new Date().toISOString();
  let distance = 39;
  let connected = true;
  let fix!: () => void;
  let closeStream!: () => Promise<void>;
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: [{ id: 'device-watch', droppedAt }] },
  }));
  await page.route('**/vessels/self/navigation/anchor', route => {
    if (connected) fix?.();
    return route.fulfill({
      json: {
        state: { value: 'on', $source: 'hoekens-anchor-alarm' },
        position: { value: { longitude: -79.95, latitude: 9.38 } },
        watchZone: { value: { type: 'circle', radius: 45 } },
        currentRadius: { value: distance, timestamp: new Date().toISOString() },
      },
    });
  });
  await page.route('**/notifications/navigation/anchor', route => route.fulfill({ status: 404 }));
  await page.routeWebSocket('**/signalk/v1/stream*', socket => {
    if (!connected) return socket.close();
    closeStream = () => socket.close();
    fix = () => socket.send(JSON.stringify({
      context: vessel,
      updates: [{
        timestamp: new Date().toISOString(),
        values: [{ path: 'navigation.position', value: { longitude: -79.95, latitude: 9.3802 } }],
      }],
    }));
    fix();
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  await waitForChart(page);
  const body = page.locator('body');
  const watch = page.getByRole('region', { name: 'Anchor watch' });
  await expect(watch.getByText('Near watch boundary', { exact: true })).toBeVisible();
  await expect(body).not.toHaveAttribute('data-permission-requested');
  await watch.getByText('Browser alerts', { exact: true }).click();
  const controls = watch.locator('.watch-device-alerts');
  await controls.getByRole('button', { name: 'Enable device alerts' }).click();
  await expect(controls.getByRole('status')).toHaveText('Notifications and vibration enabled');
  await expect(body).toHaveAttribute('data-permission-requested', 'true');
  await expect(body).not.toHaveAttribute('data-notices');
  await expect(body).not.toHaveAttribute('data-vibration');

  distance = 51;
  await expect(watch.getByRole('alert')).toHaveText('Outside watch radius');
  await expect(body).toHaveAttribute('data-notice', 'Paloma Helm · Anchor watch / Outside watch radius');
  await expect(body).toHaveAttribute('data-vibration', '600');
  await captureChart(page, 'anchor-device-alerts-' + info.project.name);

  distance = 52;
  await expect(watch.getByText('52.0 m', { exact: true }).first()).toBeVisible();
  await expect(body).toHaveAttribute('data-notices', '1');
  await watch.getByRole('button', { name: 'Acknowledge here' }).click();
  await expect(body).toHaveAttribute('data-notice-dismissed', 'true');
  await expect(body).toHaveAttribute('data-vibration', '0');
  await expect(watch.getByRole('alert')).toBeVisible();

  connected = false;
  await closeStream();
  await expect(watch.getByRole('alert')).toHaveText('Watch blind · Signal K disconnected');
  await expect(body).toHaveAttribute('data-notices', '2');
  await expect(body).toHaveAttribute('data-vibration', '180,140,180');
  await controls.getByRole('button', { name: 'Disable device alerts' }).click();
  await expect(body).toHaveAttribute('data-vibration', '0');
  await expect(controls.getByRole('status')).toHaveText('Notifications and vibration off');
});

test('report unavailability when permission is denied and the device lacks vibration', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', { value: { permission: 'default', requestPermission: async () => 'denied' } });
    Object.defineProperty(navigator, 'vibrate', { value: undefined });
  });
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({ json: { sessions: [] } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  await page.getByText('Browser alerts', { exact: true }).click();
  const controls = page.locator('.watch-device-alerts');
  await controls.getByRole('button', { name: 'Enable device alerts' }).click();
  await expect(controls.getByRole('status')).toHaveText('Device alerts unavailable');
  await expect(controls.getByRole('button', { name: 'Enable device alerts' })).toHaveAttribute('aria-pressed', 'false');
});
