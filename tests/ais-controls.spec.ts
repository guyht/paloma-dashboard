import { captureChart, showChartControls } from './capture';
import { test, expect } from '@playwright/test';
test('disable, restore and pause AIS alarms without hiding contacts', async ({
  page,
}, info) => {
  await page.goto('/');
  await showChartControls(page);
  const traffic = page.locator('.traffic-toggle');
  await traffic.click();
  await page.getByRole('button', { name: 'AIS alarms on' }).click();
  await page.reload();
  const resume = page.getByRole('button', { name: 'Resume AIS alarms' });
  await expect(resume).toBeVisible();
  await expect(page.locator('.traffic-alarm')).toHaveCount(0);
  await expect(page.locator('.traffic-marker').first()).toBeVisible();
  await captureChart(page, 'ais-disabled-' + info.project.name);
  await resume.click();
  await showChartControls(page);
  await traffic.click();
  await page.getByLabel('Pause AIS alarms').selectOption('15');
  await expect(page.locator('.alarm-muted')).toContainText('15 min');
  await resume.click();
  await expect(resume).toBeHidden();
});
