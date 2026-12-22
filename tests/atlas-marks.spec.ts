import { expect, test, type Page, type Locator } from '@playwright/test';
import { showChartControls } from './capture';
test.use({ serviceWorkers: 'block' });

const marks = Object.fromEntries(['North entrance', 'Outer mooring', 'West approach'].map((name, i) => [String(i + 1), {
  name, description: 'Enter from the west.', feature: { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-79.92 - .004*i, 9.36 + .002*i] } },
}]));
async function openMarks(page: Page) {
  await page.route('**/resources/waypoints', r => r.fulfill({ json: marks }));
  await page.goto('/');
  await showChartControls(page);
  await page.getByRole('button', {name:'Pages',exact:true}).click();
  await page.getByRole('button', {name:'Waypoints',exact:true}).click();
  return page.getByRole('complementary', { name:'Waypoint details' });
}
async function reachable(control: Locator) {
  const rect = (await control.boundingBox())!;
  expect(rect.height).toBeGreaterThanOrEqual(44);
  expect(rect.width).toBeGreaterThanOrEqual(44);
}
for (const night of [false,true]) test(`Waypoint inspection and editing use helm-sized controls (${night?'night':'day'})`, async ({page}, info) => {
  await page.addInitScript(n => localStorage.setItem('paloma-night', n ? '1':'0'),night);
  const panel = await openMarks(page);
  const selector = panel.getByRole('combobox', {name:'Saved waypoint'});
  await selector.selectOption('2');
  await expect(panel.getByRole('heading',{name:'Outer mooring'})).toBeVisible();
  await page.screenshot({path:info.outputPath('marks.png')});
  await reachable(selector);
  const go = panel.getByRole('button',{name:'Go to waypoint'});
  await reachable(go);
  await expect(go).toBeInViewport({ratio:.99});
  await panel.getByRole('button',{name:'Edit waypoint'}).click();
  await expect(panel.getByRole('heading',{name:'Edit waypoint'})).toBeVisible();
  const lat=panel.getByLabel('Latitude',{exact:true}), lon=panel.getByLabel('Longitude',{exact:true});
  await reachable(lat);
  expect((await lat.boundingBox())!.y).toBe((await lon.boundingBox())!.y);
  await lon.fill('181');
  await expect(panel.getByRole('button',{name:'Save changes'})).toBeDisabled();
  await lon.fill('-79.92');
  await expect(panel.getByRole('button',{name:'Save changes'})).toBeEnabled();
  await panel.evaluate(el=>el.scrollTop=0);
  await page.screenshot({path:info.outputPath('editor.png')});
  await panel.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(selector).toHaveValue('2');
});
