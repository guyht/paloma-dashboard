import { test, expect } from '@playwright/test';
import { fixedTraffic, showChartControls } from './capture';

test('forecast details keep the deck touch targets and the forecast visible while scrolling', async ({page, request}) => {
  await page.setViewportSize({width: 390,height: 844});
  await fixedTraffic(page, request, -79.9496, [], true);
  await page.goto('/');
  await showChartControls(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Open Weather').click();
  await button('Forecast details').click();
  const panel = page.locator('.time-inspector');
  await expect(panel.locator('.stamp')).toBeInViewport({ratio: 1});
  await expect(panel.getByRole('button', {name: 'Radar', exact: true})).toHaveCount(0);
  await expect(button('Choose weather layer')).toBeInViewport({ratio: 1});
  const small = await page.evaluate(() => Array.from(document.querySelectorAll('.time-inspector button,.time-inspector select,.time-inspector summary,.time-inspector input:not([type=checkbox]),.time-axis button'))
    .filter(node => {
      const rect = node.getBoundingClientRect();
      if (node.matches('select[aria-label="Weather field"]')) return false;
      return rect.width && rect.height && (rect.width < 44 || rect.height < 44);
    }).map(node => [node.getAttribute('aria-label') || node.textContent?.trim().slice(0,25), Math.round(node.getBoundingClientRect().width), Math.round(node.getBoundingClientRect().height)]));
  expect(small, JSON.stringify(small)).toEqual([]);
  await panel.evaluate(el => el.scrollTop = el.scrollHeight);
  await button('Acknowledge AIS').click({trial: true});
  await button('Forecast details').click();
  await expect(page.getByRole('slider',{name:'Viewing time',exact:true})).toBeInViewport();
});
