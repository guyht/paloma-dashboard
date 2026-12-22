import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';

// Keep the app worker from taking over the intercepted vessel API after first paint.
test.use({ serviceWorkers: 'block' });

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
  await showChartControls(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Vessel', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Vessel systems' });
  await panel.getByRole('tab', { name: 'Alerts' }).click();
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

test('remember the local severity filter while reporting the full active count', async ({
  page,
}, info) => {
  const timestamp = new Date().toISOString();
  const notifications = Object.fromEntries(
    ['alert', 'warn', 'alarm', 'emergency'].map((state) => [
      state,
      { timestamp, value: { state, message: state + ' message' } },
    ]),
  );
  await page.route('**/signalk/v1/api/vessels/self', (route) =>
    route.fulfill({ json: { notifications } }),
  );
  async function openAlerts() {
    await page.goto('/');
    await showChartControls(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Vessel', exact: true }).click();
    await page.getByRole('tab', { name: 'Alerts' }).click();
  }
  await openAlerts();
  const filter = page.getByLabel('Show vessel alerts');
  await filter.selectOption('Alarms and emergencies');
  await expect(page.getByText('2 of 4 active alerts shown')).toBeVisible();
  await expect(page.locator('[data-severity] h3')).toHaveText([
    'emergency message',
    'alarm message',
  ]);
  await openAlerts();
  await expect(filter).toHaveValue('Alarms and emergencies');
  await filter.selectOption('Warnings and higher');
  await expect(page.getByText('3 of 4 active alerts shown')).toBeVisible();
  await captureChart(page, 'alert-filter-' + info.project.name);
  await filter.selectOption('All active');
  await expect(page.locator('[data-severity]')).toHaveCount(4);
});
