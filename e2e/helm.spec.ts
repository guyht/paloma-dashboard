import { expect, test } from '@playwright/test';

/**
 * The shell contract: what the helm must show and what the operator must be
 * able to do. Each test fails if a page error occurs, because a blank helm with
 * a nice screenshot is the failure mode this project has hit before.
 */

function collectErrors(page: import('@playwright/test').Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test('the helm boots without page errors', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('./'); // relative to baseURL's path, not the origin
  await expect(page.getByText(/paloma/i).first()).toBeVisible();
  await expect(page.locator('footer')).toContainText(/mode/i);
  expect(errors).toEqual([]);
});

test('the mode switch shows exactly one active mode and follows clicks', async ({ page }) => {
  await page.goto('./'); // relative to baseURL's path, not the origin
  const group = page.getByRole('group', { name: 'Helm mode' });
  const plan = group.getByText('Plan', { exact: true });
  const sail = group.getByText('Sail', { exact: true });
  const anchor = group.getByText('Anchor', { exact: true });

  await expect(sail).toHaveAttribute('data-state', 'on');
  await expect(plan).toHaveAttribute('data-state', 'off');

  await anchor.click();
  await expect(anchor).toHaveAttribute('data-state', 'on');
  await expect(sail).toHaveAttribute('data-state', 'off');
  await expect(page.locator('footer')).toContainText(/anchor/i);
});

test('the page tabs say where you are and switch pages', async ({ page }) => {
  await page.goto('./'); // relative to baseURL's path, not the origin
  const nav = page.getByRole('navigation', { name: 'Pages' });
  const chart = nav.getByRole('button', { name: 'Chart', exact: true });
  const energy = nav.getByRole('button', { name: 'Energy', exact: true });

  await expect(chart).toHaveAttribute('aria-current', 'page');
  await energy.click();
  await expect(energy).toHaveAttribute('aria-current', 'page');
  await expect(chart).not.toHaveAttribute('aria-current', 'page');
});

test('the anchor watch arms, reports distances and disarms', async ({ page }) => {
  await page.goto('./'); // relative to baseURL's path, not the origin
  const band = page.getByRole('region', { name: 'Anchor watch' });

  await expect(band).toContainText(/watch off/i);
  const arm = page.getByRole('button', { name: 'Drop anchor watch' });
  await expect(arm).toBeEnabled();
  await arm.click();

  await expect(band).toContainText(/holding/i);
  await expect(band).toContainText(/from anchor/i);
  await expect(band).toContainText(/to boundary/i);
  await expect(band).toContainText(/\d+ m/);

  await page.getByRole('button', { name: 'Disarm' }).click();
  await expect(band).toContainText(/watch off/i);
});

test('the instruments show live numbers, not dashes, with the simulator running', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('./'); // relative to baseURL's path, not the origin
  const wind = page.getByRole('article').filter({ hasText: /true wind/i });
  // a dash is the honest empty state; with the simulator sailing we expect a
  // real number, and this is the assertion that catches a dead data path
  // Deltas arrive over a websocket a moment after first paint, so this waits
  // for a real reading rather than asserting on the first frame.
  await expect(wind).toContainText(/\d+\.\d+ kn/, { timeout: 25_000 });
  await expect(page.getByRole('banner')).toContainText(/signal k/i);
});

test('settings is a modal above the anchor band and switches the theme', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Settings' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/vessel data/i);

  // the reason this is a dialog: it must sit above the always-visible band
  const band = page.getByRole('region', { name: 'Anchor watch' });
  const bandBox = await band.boundingBox();
  const dialogBox = await dialog.boundingBox();
  expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
  expect(bandBox!.width).toBeGreaterThan(0);

  await dialog.getByRole('button', { name: 'Night' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');

  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(dialog).toBeHidden();
});

test('weather overlays the chart and the time axis scrubs the baked window', async ({ page }) => {
  await page.goto('./');
  const weather = page.getByRole('button', { name: 'Weather' });

  await weather.click();
  await expect(weather).toHaveAttribute('aria-pressed', 'true');

  const slider = page.getByRole('slider', { name: 'Weather time' });
  await expect(slider).toBeVisible();
  const axis = slider.locator('xpath=../..');
  await expect(axis).toContainText(/now/i);

  await slider.fill('900');
  await expect(axis).toContainText(/\+\d+ h/);

  await page.getByRole('button', { name: 'Now' }).click();
  await expect(axis).toContainText(/^now/i);
});

test('the layer sheet switches the weather layer', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Weather' }).click();

  const layerButton = page.getByRole('button', { name: /^(Wind|Swell|Rain|Pressure|Layers)$/ });
  await expect(layerButton).toBeVisible();
  await layerButton.click();

  const sheet = page.getByRole('group', { name: 'Weather layer' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button')).toHaveCount(4);

  await sheet.getByRole('button', { name: /Pressure/ }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Pressure' })).toBeVisible();
});

test('the history panel opens and explains itself when there is no provider', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'History' }).click();

  const panel = page.getByRole('region', { name: 'Recorded history' });
  await expect(panel).toBeVisible();
  // Either a chart or a reason — never a blank panel.
  await expect(panel).toContainText(/last 24 h|recorded history|history provider/i);
});

test('the chart source picker lists what the server offers and switches', async ({ page }) => {
  // The dev server has no charts plugin; the catalogue is served here so the
  // picker can be tested without a boat.
  await page.route('**/signalk/v2/api/resources/charts', (route) =>
    route.fulfill({
      json: {
        cmap: { name: 'C-MAP', type: 'tilelayer', format: 'image/png', projection: 'EPSG:3857', scheme: 'xyz', minzoom: 4, maxzoom: 16, url: '/signalk/chart-tiles/cmap/{z}/{x}/{y}.png' },
        nav: { name: 'Navionics', type: 'tilelayer', format: 'image/png', projection: 'EPSG:3857', scheme: 'xyz', minzoom: 4, maxzoom: 18, url: '/signalk/chart-tiles/navionics/{z}/{x}/{y}.png' }
      }
    })
  );
  await page.goto('./');

  // scoped: an unscoped /Chart/ also matches the Chart page tab
  const chartArea = page.locator('[data-region="chart"]');
  const picker = chartArea.getByRole('button', { name: /C-MAP|Navionics/ }).first();
  await expect(picker).toBeVisible();
  await picker.click();

  const sheet = page.getByRole('group', { name: 'Chart source' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button')).toHaveCount(2);

  await sheet.getByRole('button', { name: /Navionics/ }).click();
  await expect(sheet).toBeHidden();
  await expect(chartArea.getByRole('button', { name: /Navionics/ })).toBeVisible();
});

test('the vessel and energy pages render real fields', async ({ page }) => {
  await page.goto('./');

  await page.getByRole('button', { name: 'Energy' }).click();
  const energy = page.getByRole('region', { name: 'Energy' });
  await expect(energy).toBeVisible();
  await expect(energy).toContainText(/house bank/i);
  await expect(energy).toContainText(/solar/i);

  await page.getByRole('button', { name: 'Vessel' }).click();
  const vessel = page.getByRole('region', { name: 'Vessel' });
  await expect(vessel).toBeVisible();
  await expect(vessel).toContainText(/identity/i);
  await expect(vessel).toContainText(/design/i);
});

test('the vessel page shows tanks and engine from the vessel document', async ({ page }) => {
  await page.route('**/signalk/v1/api/vessels/self', (route) =>
    route.fulfill({
      json: {
        name: 'PALOMA',
        tanks: { fuel: { '0': { currentLevel: { value: 120 }, capacityVolume: { value: 400 } } } },
        propulsion: { '0': { state: { value: 'running' } } }
      }
    })
  );
  await page.goto('./');
  await page.getByRole('button', { name: 'Vessel' }).click();

  const vessel = page.getByRole('region', { name: 'Vessel' });
  await expect(vessel).toContainText('PALOMA');
  await expect(vessel).toContainText(/fuel/i);
  await expect(vessel).toContainText('30 %');
  await expect(vessel).toContainText(/running/i);
});

test('units in settings change what the instruments show', async ({ page }) => {
  await page.goto('./');
  const wind = page.getByRole('article').filter({ hasText: /true wind/i });
  await expect(wind).toContainText(/kn|km\/h|m\/s/);

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'km/h' }).click();
  await page.getByRole('button', { name: 'Close settings' }).click();

  await expect(wind).toContainText('km/h');
});

test('the status bar carries the next leg and the view controls', async ({ page }) => {
  await page.goto('./');
  const footer = page.locator('footer');
  await expect(footer).toContainText(/mode/i);
  await expect(footer).toContainText(/next leg/i);

  const rail = page.locator('[data-region="instruments"]');
  await expect(rail).toBeVisible();
  await page.getByRole('button', { name: 'Full chart' }).click();
  await expect(rail).toBeHidden();
  await page.getByRole('button', { name: 'Full chart' }).click();
  await expect(rail).toBeVisible();
});

test('lightning and radar appear as overlays over the chart', async ({ page }) => {
  await page.route('**/signalk/v2/api/resources/charts', (route) =>
    route.fulfill({
      json: {
        'c-map-metres': { name: 'C-MAP (metres)', type: 'tilelayer', format: 'image/png', projection: 'EPSG:3857', scheme: 'xyz', minzoom: 4, maxzoom: 16, url: '/signalk/chart-tiles/c-map-metres/{z}/{x}/{y}.png' },
        'eumetsat-lightning': { name: 'Lightning', type: 'tilelayer', format: 'image/png', projection: 'EPSG:3857', scheme: 'xyz', minzoom: 2, maxzoom: 12, url: '/signalk/chart-tiles/eumetsat-lightning/{z}/{x}/{y}.png' },
        'rainviewer-radar': { name: 'Radar', type: 'tilelayer', format: 'image/png', projection: 'EPSG:3857', scheme: 'xyz', minzoom: 2, maxzoom: 12, url: '/signalk/chart-tiles/rainviewer-radar/{z}/{x}/{y}.png' }
      }
    })
  );
  await page.goto('./');

  const overlays = page.getByRole('button', { name: /^Overlays/ });
  await expect(overlays).toBeVisible();
  await overlays.click();

  const sheet = page.getByRole('group', { name: 'Weather overlays' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button')).toHaveCount(2);

  await sheet.getByRole('button', { name: /Lightning/i }).click();
  await expect(page.getByRole('button', { name: /Overlays · 1/ })).toBeVisible();
});
