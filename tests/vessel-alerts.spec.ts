import { expect, test } from '@playwright/test';
import { captureChart } from './capture';

test('order vessel notifications, retain reports on loss and confirm clearance after recovery', async ({
  page,
}, info) => {
  let phase: 'active' | 'offline' | 'clear' = 'active';
  const timestamp = new Date().toISOString();
  const report = (state: string, message: string) => ({
    timestamp,
    $source: 'bench',
    value: { state, message, method: ['visual'] },
  });
  await page.route('**/signalk/v1/api/vessels/self', (route) => {
    if (phase === 'offline') return route.fulfill({ status: 503 });
    return route.fulfill({
      json: {
        name: 'Paloma',
        notifications: {
          battery: report('normal', 'Battery restored'),
          cleared: { timestamp, value: null },
          ...(phase === 'active'
            ? {
                depth: report('warn', 'Low depth'),
                bilge: report('emergency', 'High bilge water'),
                voltage: report('alert', 'House bank discharging'),
                engine: report('alarm', 'High engine temperature'),
              }
            : {}),
        },
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Vessel', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Vessel systems' });
  await panel.getByLabel('View').selectOption('Alerts');
  await expect(panel.getByRole('article').locator('h3')).toHaveText([
    'High bilge water',
    'High engine temperature',
    'Low depth',
    'House bank discharging',
  ]);
  await expect(panel.getByRole('article').first()).toContainText(
    /Updated .* UTC/,
  );
  await captureChart(page, 'vessel-alerts-' + info.project.name);
  phase = 'offline';
  await expect(panel.getByRole('status')).toContainText(
    'Alert updates unavailable · last checked',
    { timeout: 12000 },
  );
  await expect(panel.getByRole('article')).toHaveCount(4);
  phase = 'clear';
  await expect(panel.getByRole('status')).toHaveText('No active alerts', {
    timeout: 12000,
  });
  await expect(panel.getByRole('article')).toHaveCount(0);
});
