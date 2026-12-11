import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';

test('enable browser watch sound and silence a boundary alarm without clearing the watch', async ({ page, request }, info) => {
  await page.addInitScript(() => {
    class AudioProbe {
      currentTime = 0;
      state = 'suspended';
      onstatechange?: () => void;
      destination = {};
      async resume() {
        this.state = 'running';
        this.onstatechange?.();
      }
      async close() {
        this.state = 'closed';
      }
      createOscillator() {
        return {
          frequency: { value: 0 },
          connect() {},
          disconnect() {},
          start() {
            document.body.dataset.tones = String(Number(document.body.dataset.tones ?? 0) + 1);
          },
          stop(at?: number) {
            if (at === undefined) document.body.dataset.toneStopped = 'true';
          },
        };
      }
      createGain() {
        return { connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } };
      }
    }
    Object.defineProperty(window, 'AudioContext', { value: AudioProbe });
  });
  const vessel = await (await request.get('/signalk/v1/api/self')).json();
  const droppedAt = new Date().toISOString();
  let distance = 23;
  let fix!: () => void;
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({
    json: { sessions: [{ id: 'audible-watch', droppedAt }] },
  }));
  await page.route('**/vessels/self/navigation/anchor', route => {
    fix?.();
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
  distance = 51.5;
  await expect(watch.getByRole('alert')).toHaveText('Outside watch radius');
  await expect(body).not.toHaveAttribute('data-tones', /./);
  const bandHeight = (await watch.boundingBox())!.height;
  await watch.getByText('Browser alerts', { exact: true }).click();
  await expect.poll(async () => (await watch.boundingBox())?.height).toBe(bandHeight);
  const settings = watch.locator('.watch-sound');
  await settings.getByRole('button', { name: 'Enable sound' }).click();
  await expect(settings.getByRole('status')).toHaveText('Sound enabled');
  await expect(body).toHaveAttribute('data-tones', /^[1-9]\d*$/);

  await watch.getByRole('button', { name: 'Acknowledge here' }).click();
  await expect(body).toHaveAttribute('data-tone-stopped', 'true');
  await expect(watch.getByRole('alert')).toHaveText('Outside watch radius');
  await expect(watch.getByRole('button', { name: 'Acknowledged here' })).toBeDisabled();
  await captureChart(page, 'anchor-browser-sound-' + info.project.name);

  const previous = Number(await body.getAttribute('data-tones'));
  distance = 23;
  await expect(watch.getByText('Watch armed', { exact: true })).toBeVisible();
  distance = 52;
  await expect.poll(async () => Number(await body.getAttribute('data-tones'))).toBeGreaterThan(previous);
  await settings.getByRole('button', { name: 'Disable sound' }).click();
  await expect(settings.getByRole('status')).toHaveText('Sound off');
});

test('unlock native browser audio with an explicit tap', async ({ page }) => {
  await page.route('**/hoekens-anchor-alarm/sessions', route => route.fulfill({ json: { sessions: [] } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Anchor', exact: true }).click();
  const watch = page.getByRole('region', { name: 'Anchor watch' });
  await watch.getByText('Browser alerts', { exact: true }).click();
  const settings = watch.locator('.watch-sound');
  await expect(settings.getByRole('status')).toHaveText('Sound off');
  await settings.getByRole('button', { name: 'Enable sound' }).click();
  await expect(settings.getByRole('status')).toHaveText('Sound enabled');
  await settings.getByRole('button', { name: 'Disable sound' }).click();
  await expect(settings.getByRole('status')).toHaveText('Sound off');
});
