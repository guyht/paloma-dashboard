import { test, expect } from '@playwright/test';
import { drag } from './drag';
import { captureChart, showChartControls } from './capture';

test.use({serviceWorkers:'block'});

test('drag route points and legs directly and reopen from Routes', async ({
  page, browserName,
}, info) => {
  await page.route('**/signalk/v2/api/resources/routes', async (r) => {
    const res = await r.fetch();
    const data = await res.json();
    await r.fulfill({
      json: Object.fromEntries(
        Object.entries(data).filter(
          ([, v]) => (v as { name: string }).name === info.project.name,
        ),
      ),
    });
  });
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes' }).click();
  const editOnChart = page.getByRole('button', { name: 'Edit on chart', exact: true });
  const routeDetails = page.getByRole('button', { name: 'Route details', exact: true });
  await editOnChart.click();
  await expect(routeDetails).toBeVisible();
  const canvas = page.locator('.canvas');
  const box = (await canvas.boundingBox())!;
  for (const x of [0.21, 0.72])
    await canvas.click({
      position: { x: box.width * x, y: box.height * 0.53 },
    });
  const move = async (name: string, dy: number) => {
    const b = (await page
      .getByRole('button', { name, exact: true })
      .boundingBox())!;
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    await drag(
      page,
      { x, y },
      { x: x + 12, y: y + dy },
      browserName === 'chromium' && !!info.project.use.hasTouch,
    );
  };
  await move('Insert on leg 1', -45);
  await expect(
    page.getByRole('button', { name: 'Route point 3' }),
  ).toBeVisible();
  await routeDetails.click();
  const leg = page.locator('.route-row').nth(1);
  const before = await leg.textContent();
  await editOnChart.click();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '3',
  );
  await move('Route point 2', 90);
  await routeDetails.click();
  await expect(leg).not.toHaveText(before!);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(leg).toHaveText(before!);
  await page.getByLabel('Route name', { exact: true }).fill(info.project.name);
  await page.getByRole('button', { name: 'Save route' }).click();
  await expect(page.getByText('Route saved', { exact: true })).toBeVisible();
  const savedId = await page.locator('[data-editor-id]').getAttribute('data-editor-id') as string;
  await page.getByRole('button', { name: 'New route', exact: true }).click();
  await page.getByRole('button', { name: 'Find route' }).click();
  await page.locator(`[data-route-id="${savedId}"]`).click();
  await expect(page.getByLabel('Route name', { exact: true })).toHaveValue(
    info.project.name,
  );
  await expect(
    page.getByRole('button', { name: 'Review passage' }),
  ).toBeVisible();
  await editOnChart.click();
  await expect(page.locator('.chart')).toHaveAttribute(
    'data-visible-route-points',
    '3',
  );
  await captureChart(page, 'route-handles-' + info.project.name);
  await page.getByRole('button', { name: 'Review passage' }).click();
  await expect(page.locator('[data-review-id]')).toHaveText(info.project.name);
});

test('full chart keeps the route tools below all points while dragging and undoing', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', { name: 'Open Routes' }).click();
  await page.getByRole('button', { name: 'New route', exact: true }).click();
  await page.getByRole('button', { name: 'Edit on chart', exact: true }).click();
  const bar = page.getByRole('complementary', { name: 'Route editor' });
  const canvas = page.locator('.maplibregl-canvas');
  // The raster now runs behind the dock. Drag only in the exposed chart.
  const box = (await page.locator('.chart .canvas').boundingBox())!;
  expect((await bar.boundingBox())!.y).toBeGreaterThanOrEqual(
    box.y + box.height - 1,
  );
  const name = bar.getByRole('textbox', { name: 'Route name' });
  await name.fill('West channel');
  for (const [x, y] of [
    [0.16, 0.55],
    [0.4, 0.28],
    [0.69, 0.2],
  ]) {
    const position = { x: box.width * x, y: box.height * y };
    if (info.project.use.hasTouch) await canvas.tap({ position });
    else await canvas.click({ position });
  }
  const save = bar.getByRole('button', { name: 'Save & go' });
  await expect(save).toBeInViewport();
  await expect(save).toBeEnabled();
  const length = bar.locator('.route-info span');
  const before = await length.innerText();
  const point = page.getByRole('button', {
    name: 'Route point 2',
    exact: true,
  });
  const pin = (await point.boundingBox())!;
  const x = pin.x + pin.width / 2,
    y = pin.y + pin.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + box.width * 0.01, y + box.height * 0.12, {
    steps: 6,
  });
  await expect(page.locator('.handles .original')).toBeVisible();
  await expect(point).toHaveAttribute('aria-pressed', 'true');
  await expect(length).not.toHaveText(before);
  await captureChart(page, 'route-drag-' + info.project.name);
  await page.mouse.up();
  await expect(page.locator('.handles .original')).toHaveCount(0);
  await bar.getByRole('button', { name: 'Undo' }).click();
  await expect(length).toHaveText(before);
  await bar.getByRole('button', { name: 'Redo' }).click();
  await expect(length).not.toHaveText(before);
  await bar.getByRole('button', { name: 'Fit route' }).click();
  await expect(point).toBeInViewport();
  await captureChart(page, 'route-bar-' + info.project.name);
  await page.getByRole('button', { name: 'Route details', exact: true }).click();
  await expect(page.getByLabel('Route name')).toHaveValue('West channel');
  await expect(page.locator('.route-row')).toHaveCount(3);
});
