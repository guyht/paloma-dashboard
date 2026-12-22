import {expect, test} from '@playwright/test';
import {captureScreen, fixedTraffic, showChartControls} from './capture';

test('Weather Details ends at forecast layer controls, without chart configuration', async ({page, request}, info) => {
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', {name:'Open Weather', exact:true}).click();
  await expect(page.locator('.stamp [role=status]').first()).toContainText('Boat feed');
  await page.getByRole('button', {name:'Forecast details',exact:true}).click();
  const details = page.locator('.forecast-body');
  await expect(details.getByLabel(/overlay opacity/i)).toBeVisible();
  await expect(details.getByText('Chart overlays',{exact:true})).toHaveCount(0);
  await expect(details.getByText(/Forecast source ·|Satellite imagery|Forecast packs|Forecast spots/i)).toHaveCount(0);
  await captureScreen(page, 'weather-details-' + info.project.name);
  await page.getByRole('button', {name:'Choose weather layer',exact:true}).click();
  await expect(page.getByRole('dialog', {name:'Weather layers'}).getByRole('button', {name:'Lightning',exact:true})).toBeVisible();
});
