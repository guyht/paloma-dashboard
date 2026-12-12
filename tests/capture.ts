import { expect, test, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export async function waitForChart(page: Page) {
  await expect(page.locator('.chart')).toHaveAttribute('data-ready', 'true', {
    timeout: 25000,
  });
}

export async function captureChart(page: Page, name: string) {
  const directory = process.env.HELM_EVIDENCE;
  if (!directory) return;
  await waitForChart(page);
  await captureScreen(page, name);
}

export async function captureScreen(page: Page, name: string) {
  const directory = process.env.HELM_EVIDENCE;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  const path = join(directory, name + '.png');
  await page.screenshot({ path });
  await test.info().attach(name, { path, contentType: 'image/png' });
}
