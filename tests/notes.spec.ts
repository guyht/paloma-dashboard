import { test, expect } from '@playwright/test';
import { captureChart, showChartControls, waitForChart } from './capture';

test('place, reopen, move and delete a chart annotation', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined });
  });
  await page.goto('/');
  const chart = page.locator('.chart');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Chart notes', exact: true }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title', { exact: true }).fill('West entrance');
  await page.getByLabel('Note text').fill('Keep the old pier in sight.');
  const canvas = page.locator('.canvas');
  async function place(x: number) {
    const size = (await canvas.boundingBox())!;
    await canvas.click({
      position: { x: size.width * x, y: size.height * 0.36 },
    });
  }
  await place(0.4);
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByText('Note saved')).toBeVisible();
  await page.reload();
  await showChartControls(page);
  const pin = page.getByLabel('Chart note: West entrance', { exact: true });
  const measure = page.getByRole('button', { name: 'Measure distance and bearing' });
  await measure.click();
  await expect(pin).toHaveAttribute('inert', '');
  const bounds = (await pin.boundingBox())!;
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(page.locator('.measure-result [role=status]')).toHaveText('Tap end point');
  await measure.click();
  await pin.click();
  const panel = page.getByRole('complementary', { name: 'Chart notes' });
  await expect(panel.getByText('Keep the old pier in sight.')).toBeVisible();
  const original = await panel.getByText(/° latitude/).innerText();
  await panel.getByRole('button', { name: 'Edit note' }).click();
  await panel.getByRole('button', { name: 'Move on chart' }).click();
  await place(0.72);
  await panel.getByRole('button', { name: 'Save note' }).click();
  await expect(panel.getByText(/° latitude/)).not.toHaveText(original);
  await captureChart(page, 'notes-' + info.project.name);
  await panel.getByRole('button', { name: 'Delete note' }).click();
  await panel.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(panel.getByText('No saved chart notes.')).toBeVisible();
  await page.reload();
  await waitForChart(page);
  await expect(pin).toHaveCount(0);
});

test('keep the saved revision when two tabs edit a chart note', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.getByRole('button', { name: 'Chart notes', exact: true }).click();
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Mooring');
  await waitForChart(page);
  await page.locator('.canvas').click({ position: { x: 160, y: 200 } });
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByText('Note saved')).toBeVisible();
  await page.getByRole('button', { name: 'Edit note' }).click();
  await page.getByLabel('Note text').fill('First draft');

  const second = await context.newPage();
  await second.goto('/');
  await showChartControls(second);
  await second.getByRole('button', { name: 'Pages', exact: true }).click();
  await second.getByRole('button', { name: 'Chart notes', exact: true }).click();
  await second.getByLabel('Saved notes').selectOption({ label: 'Mooring' });
  await second.getByRole('button', { name: 'Edit note' }).click();
  await second.getByLabel('Note text').fill('Second tab saved');
  await second.getByRole('button', { name: 'Save note' }).click();
  await expect(second.getByText('Note saved')).toBeVisible();
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(
    page.getByText(/This note changed in another tab/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('Second tab saved')).toBeVisible();
});
