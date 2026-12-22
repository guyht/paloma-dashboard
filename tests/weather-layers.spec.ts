import { expect, test } from '@playwright/test';
import { captureScreen, fixedTraffic, showChartControls } from './capture';

test('weather chooser keeps its exit visible and separates forecasts from observations', async ({page, request}, info) => {
  await page.setViewportSize({width: 390, height: 844});
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  const button = (name: string) => page.getByRole('button', {name, exact: true});
  await button('Open Weather').click();
  const time = page.getByRole('slider', {name: 'Viewing time', exact: true});
  await expect(button('Choose weather layer')).toBeVisible();
  await time.fill('6');
  await button('Choose weather layer').click();
  const menu = page.getByRole('dialog', {name: 'Weather layers'});
  await expect(menu).toBeVisible();
  await captureScreen(page, 'layers-' + info.project.name);
  await page.setViewportSize({width: 320, height: 568});
  const clipped = await menu.getByRole('button').evaluateAll(buttons => buttons
    .filter(b => b.scrollWidth > b.clientWidth || b.clientHeight < 44 || b.clientWidth < 44)
    .map(b => b.getAttribute('aria-label')));
  expect(clipped).toEqual([]);
  await page.setViewportSize({width: 667, height: 375});
  await menu.getByText(/blank map/i).scrollIntoViewIfNeeded();
  await captureScreen(page, 'layers-short-' + info.project.name);
  await expect(button('Close layers')).toBeInViewport({ratio:1, timeout:1500});
  await expect(menu.getByRole('group', {name:'Observations'}).getByRole('button', {name:'Lightning',exact:true})).toBeVisible();
  const sea = menu.getByRole('group', {name:'Sea'});
  await sea.getByRole('button', {name:'Waves', exact:true}).click();
  await expect(menu).toHaveCount(0);
  await expect(button('Choose weather layer')).toContainText('Waves');
  await expect(time).toHaveValue('6');
  await button('Choose weather layer').click();
  await expect(sea.getByRole('button', {name:'Waves', exact:true})).toHaveAttribute('aria-pressed', 'true');
  await button('Close layers').click();
  await page.setViewportSize({width: 390, height: 844});
  await button('Forecast details').click();
  await button('Pages').click();
  await button('Night display').click();
  await button('Choose weather layer').click();
  await captureScreen(page, 'layers-night-' + info.project.name);
  await expect(menu).toHaveCSS('background-color', 'rgb(20, 35, 40)');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});