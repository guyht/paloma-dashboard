import { expect, test } from '@playwright/test';

const tiles = 11;

test('the boat screen carries the old helm type and fits its screen', async ({ page }, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Boat screen' }).click();

  const screen = page.locator('.boat-screen');
  await expect(screen).toBeVisible();
  await expect(page.locator('.bd-tile')).toHaveCount(tiles);
  await expect(page.locator('.bd-head h1')).toContainText('Boat');

  // The type identity is deliberate: the previous helm shipped these two
  // self-hosted families, and system-ui is only the fallback.
  expect(
    await page.evaluate(async () => {
      await document.fonts.ready;
      return {
        silkscreen: document.fonts.check('400 12px "Silkscreen"'),
        chivo: document.fonts.check('400 12px "Chivo Mono"'),
        caption: getComputedStyle(document.querySelector('.bd-cap h2')!).fontFamily,
        number: getComputedStyle(document.querySelector('.bd-hero b')!).fontFamily,
        unit: getComputedStyle(document.querySelector('.bd-hero small')!).fontFamily,
      };
    }),
  ).toMatchObject({
    silkscreen: true,
    chivo: true,
    // The helm's roles: labels in Silkscreen, every number in Chivo Mono.
    caption: expect.stringContaining('Silkscreen'),
    number: expect.stringContaining('Chivo Mono'),
    unit: expect.stringContaining('Chivo Mono'),
  });

  // At the helm's own viewport nothing may hang below the fold. A phone is
  // allowed to scroll the tile grid.
  if (info.project.use.viewport!.width >= 768) {
    const overflow = await screen.evaluate(
      (el) => el.scrollHeight - el.clientHeight,
    );
    expect(overflow).toBeLessThanOrEqual(2);
  }
});

test('a horizontal swipe swaps chart and boat screens', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('phone'), 'the phone grid scrolls vertically');
  await page.goto('/');
  await expect(page.locator('.workspace')).toBeVisible();

  const chart = page.locator('.workspace');
  const box = (await chart.boundingBox())!;
  // Start on the instrument rail, not the chart canvas: a drag there is a map pan.
  const x = box.x + box.width - 60;
  await page.mouse.move(x, box.y + box.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 5; step += 1)
    await page.mouse.move(x - step * 24, box.y + box.height / 2);
  await page.mouse.up();

  await expect(page.locator('.boat-screen')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Boat screen' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // And back, swiping right anywhere on the dashboard.
  const boat = (await page.locator('.boat-screen').boundingBox())!;
  await page.mouse.move(boat.x + boat.width / 2, boat.y + 120);
  await page.mouse.down();
  for (let step = 1; step <= 5; step += 1)
    await page.mouse.move(boat.x + boat.width / 2 + step * 24, boat.y + 120);
  await page.mouse.up();
  await expect(page.locator('.workspace')).toBeVisible();
});
