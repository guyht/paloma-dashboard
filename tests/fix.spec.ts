import { captureChart } from './capture';
import { test, expect } from '@playwright/test';
test('withhold current distance and keep the watch armed during GPS loss', async ({
  request,
  page,
}, info) => {
  await request.post('/plugins/hoekens-anchor-alarm/raiseAnchor', { data: {} });
  await expect
    .poll(async () =>
      (
        await request.post('/plugins/hoekens-anchor-alarm/dropAnchor', {
          data: { zone: { type: 'circle', radius: 200 } },
        })
      ).ok(),
    )
    .toBe(true);
  let lose = false;
  const self = await (await request.get('/signalk/v1/api/self')).json();
  await page.routeWebSocket('**/signalk/v1/stream*', (ws) => {
    const server = ws.connectToServer();
    server.onMessage((raw) => {
      if (typeof raw !== 'string') {
        ws.send(raw);
        return;
      }
      const frame = JSON.parse(raw);
      if (lose && frame.context === self)
        for (const update of frame.updates ?? [])
          for (const field of update.values ?? [])
            if (field.path === 'navigation.position') field.value = null;
      ws.send(JSON.stringify(frame));
    });
  });
  try {
    await page.goto('/');
    await expect(page.getByText('Watch armed', { exact: true })).toBeVisible();
    lose = true;
    await expect(page.getByText('No position', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Anchor watch' }),
    ).toContainText('— m');
    await expect(page.getByText('TO BOUNDARY', { exact: true }).locator('..')).toContainText('— m');
    await expect(page.getByLabel('Last known position', { exact: true })).toBeVisible();
    const fixAge = page.getByText(/^Last fix \d+ s ago$/);
    await expect(fixAge).toBeVisible();
    await captureChart(page, 'last-fix-' + info.project.name);
    lose = false;
    await expect(page.getByText('Watch armed', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Vessel position', { exact: true })).toBeVisible();
    await expect(fixAge).toHaveCount(0);
  } finally {
    await request.post('/plugins/hoekens-anchor-alarm/raiseAnchor', {
      data: {},
    });
  }
});
