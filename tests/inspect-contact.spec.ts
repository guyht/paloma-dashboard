import { expect, test } from '@playwright/test';
import { captureChart, showChartControls } from './capture';
test('tap the AIS marker or its label without leaving or zooming the chart', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  const pin = page.getByRole('button', { name: 'Inspect Crossing simulator' });
  await expect(pin).toBeVisible();
  const canvas = page.locator('.canvas');
  const before = await canvas.getAttribute('data-view');
  const card = page.getByRole('dialog', { name: 'AIS vessel' });
  if (info.project.use.hasTouch) await pin.tap();
  else await pin.dblclick();
  await expect(card).toContainText('Crossing simulator');
  await expect(card).toContainText('CPA');
  await expect(page.locator('.selected-contact-label')).toHaveCount(0);
  await expect(page.locator('.traffic-toggle')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  if (['phone', 'ipad-portrait'].includes(info.project.name)) {
    const mapBox = (await canvas.boundingBox())!;
    const dock = (await card.boundingBox())!;
    const workspace = (await page.locator('.workspace').boundingBox())!;
    expect(dock.y).toBeGreaterThanOrEqual(mapBox.y + mapBox.height - 1);
    expect(Math.abs(dock.y + dock.height - workspace.y - workspace.height)).toBeLessThan(2);
    await expect(page.locator('.readings')).toBeHidden();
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

test('watch a vessel and frame both positions directly from the chart', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  const pin = page.getByRole('button', { name: 'Inspect Crossing simulator' });
  if (info.project.use.hasTouch) await pin.tap();
  else await pin.click();
  const card = page.getByRole('dialog', { name: 'AIS vessel' });
  await expect(
    card.getByRole('img', { name: /Contact bearing .*north up/ }),
  ).toBeVisible();
  await expect(card).toContainText(/Closing|Opening|Steady/);
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  const watch = card.getByRole('button', { name: 'Watch contact' });
  await watch.click();
  await expect(watch).toHaveAttribute('aria-pressed', 'true');
  const canvas = page.locator('.canvas');
  const zoom = async () =>
    Number((await canvas.getAttribute('data-view'))?.split(',')[2]);
  const before = await zoom();
  await card.getByRole('button', { name: 'Fit both vessels' }).click();
  await expect.poll(zoom).toBeGreaterThan(before);
  await expect(page.locator('.traffic-toggle')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(card).toBeVisible();
  const own = page.getByRole('img', { name: 'Vessel position', exact: true });
  for (const vessel of [own, pin]) {
    const box = (await vessel.boundingBox())!;
    const overlay = (await card.boundingBox())!;
    const map = (await canvas.boundingBox())!;
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    expect(x).toBeGreaterThan(map.x);
    expect(x).toBeLessThan(map.x + map.width);
    expect(y).toBeGreaterThan(map.y);
    expect(y).toBeLessThan(map.y + map.height);
    expect(y < overlay.y || x > overlay.x + overlay.width).toBe(true);
  }
  await captureChart(page, 'fit-contact-' + info.project.name);
  await card.getByRole('button', { name: 'Open in Traffic' }).click();
  await expect(card).toHaveCount(0);
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  const watched = panel.getByRole('button', { name: 'Watch contact' });
  await expect(watched).toHaveAttribute('aria-pressed', 'true');
  await watched.click();
  await expect(watched).toHaveAttribute('aria-pressed', 'false');
});

test('Escape closes Pages before dismissing the AIS contact beneath it', async ({ page }) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', {name: 'Inspect Crossing simulator'}).click();
  const contact = page.getByRole('dialog', {name: 'AIS vessel'});
  await expect(contact).toBeVisible();
  const more = page.getByRole('button', {name: 'More', exact:true});
  await more.click();
  const pages = page.getByRole('dialog', {name:'Dashboard pages'});
  await expect(pages).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pages).toHaveCount(0);
  await expect(contact).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(contact).toHaveCount(0);
});
