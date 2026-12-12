import {test,expect,type Page} from '@playwright/test';
import {captureChart,waitForChart} from './capture';
async function catalogue(page:Page){
  await page.route('**/signalk/v2/api/resources/charts',async r=>{
    const url='/signalk/chart-tiles/colon/{z}/{x}/{y}';
    await r.fulfill({json:{cached:{name:'Satellite cached',url,format:'png'},son:{name:'Navionics SonarChart',url,format:'png'},sat:{name:'Satellite non-cached',url,format:'png'}}});
  });
  await page.goto('/');
  await waitForChart(page);
}
test('remember the selected raster resource',async({page})=>{
  await catalogue(page);
  await expect(page.locator('.chart-source')).toContainText('Navionics');
  await page.getByRole('button',{name:'Satellite',exact:true}).click();
  await page.reload();
  await expect(page.locator('.chart-source')).toContainText('Satellite non-cached');
});
