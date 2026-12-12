import { expect, test } from '@playwright/test';
import { captureChart, waitForChart } from './capture';
test('tap the AIS marker or its label without leaving or zooming the chart', async ({
  page,
}, info) => {
  await page.goto('/');
  await waitForChart(page);
  const pin = page.getByRole('button', { name: 'Inspect Crossing simulator' });
  await expect(pin).toBeVisible();
  const canvas = page.locator('.canvas');
  const before = await canvas.getAttribute('data-view');
  const card = page.getByRole('dialog', { name: 'AIS vessel' });
  if (info.project.use.hasTouch) await pin.tap();
  else await pin.dblclick();
  await expect(card).toContainText('Crossing simulator');
  await expect(card).toContainText('CPA');
  await expect(page.locator('.traffic-toggle')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  if (info.project.name === 'phone') {
    const mapBox = (await canvas.boundingBox())!;
    expect((await card.boundingBox())!.y).toBeGreaterThanOrEqual(
      mapBox.y + mapBox.height - 1,
    );
  }
  await captureChart(page, 'contact-' + info.project.name);
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  expect((await canvas.getAttribute('data-view'))!.split(',').slice(2)).toEqual(
    before!.split(',').slice(2),
  );
  const label = page.getByRole('button', {
    name: 'Vessel details for Crossing simulator',
  });
  if (await label.isVisible()) {
    await label.click();
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Close vessel' }).click();
  }
});
