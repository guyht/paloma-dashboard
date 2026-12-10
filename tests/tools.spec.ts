import { test, expect } from '@playwright/test';
import { captureChart } from './capture';
import { prettyValue } from '../src/systems';
test('marine energy units', () => {
  expect(prettyValue(3600000, 'J')).toBe('1 kWh');
  expect(prettyValue(7200, 'C')).toBe('2 Ah');
  expect(prettyValue(273.15, 'K')).toBe('0 °C');
  expect(prettyValue(null, 'W')).toBe('—');
});
test('measure the chart, inspect house voltage and persist night display', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.chart')).toHaveAttribute('data-ready', 'true');
  await page
    .getByRole('button', { name: 'Measure distance and bearing' })
    .click();
  await page.locator('.canvas').click({ position: { x: 100, y: 140 } });
  await page.locator('.canvas').click({ position: { x: 180, y: 180 } });
  await expect(page.locator('.measure-result')).toHaveText(/nm · \d+° T/);
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  await expect(
    page.getByRole('complementary', { name: 'Energy' }),
  ).toContainText('28.2 V');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Night display' }).click();
  await page.reload();
  await expect(page.locator('main')).toHaveClass(/night/);
});

test('adjust either end of a chart measurement and reset it', async ({
  page,
}, info) => {
  await page.goto('/');
  await expect(page.locator('.chart')).toHaveAttribute('data-ready', 'true');
  const toggle = page.getByRole('button', {
    name: 'Measure distance and bearing',
  });
  await toggle.click();
  const canvas = page.locator('canvas.maplibregl-canvas');
  const bounds = (await canvas.boundingBox())!;
  const place = (x: number, y: number) => {
    const position = { x: x * bounds.width, y: y * bounds.height };
    return info.project.use.hasTouch
      ? canvas.tap({ position })
      : canvas.click({ position });
  };
  const result = page.locator('.measure-result [role=status]');
  await place(0.2, 0.7);
  await place(0.7, 0.72);
  await expect(result).toHaveText(/nm · \d+° T/);
  const original = await result.innerText();
  await page.getByRole('button', { name: 'Move start' }).click();
  await expect(result).toHaveText('Tap new start point');
  await place(0.45, 0.7);
  await expect(result).toHaveText(/nm · \d+° T/);
  expect(parseFloat(await result.innerText())).toBeLessThan(
    parseFloat(original),
  );
  await page.getByRole('button', { name: 'Move end' }).click();
  await place(0.2, 0.7);
  await expect(result).toHaveText(/nm · 2[67]\d° T/);
  await captureChart(page, 'measure-' + info.project.name);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(result).toHaveText('Tap start point');
  await canvas.focus();
  await canvas.press('Enter');
  await expect(result).toHaveText('Tap end point');
  await canvas.press('Space');
  await expect(result).toHaveText(/0.00 nm/);
  await canvas.press('Escape');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(result).toHaveCount(0);
});

test('plot recorded battery charge on a full day axis with gaps', async ({
  page,
}, info) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Energy', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Energy' });
  await expect(panel).toContainText('28.2 V');
  await page.evaluate(async () => {
    const vessel = await (await fetch('/signalk/v1/api/self')).json();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('paloma-helm-recordings');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('points', 'readwrite');
    const end = Math.floor(Date.now() / 10000) * 10000;
    const path = 'electrical.batteries.house.capacity.stateOfCharge';
    for (const [hoursAgo, start, finish] of [
      [28, 0.1, 0.1],
      [20, 0.8, 0.6],
      [6, 0.6, 0.9],
    ]) {
      for (let step = 0; step <= 720; step++) {
        tx.objectStore('points').put({
          vessel,
          time: end - hoursAgo * 3600000 + step * 10000,
          position: [-79.9, 9.36],
          readings: { [path]: start + (step / 720) * (finish - start) },
        });
      }
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  });
  await panel
    .getByLabel('Last 24 hours')
    .selectOption({ label: 'State of charge · %' });
  const figure = panel.getByRole('figure', { name: 'Recorded energy history' });
  await expect(figure).toContainText('Low 60 % · High 90 %', {
    timeout: 15000,
  });
  await expect(figure).toContainText(/Last recorded 90 % · \d\d:\d\d UTC/);
  const geometry = await figure.locator('path').getAttribute('d');
  const starts = [...geometry!.matchAll(/M([\d.]+)/g)].map((match) =>
    Number(match[1]),
  );
  expect(starts).toHaveLength(2);
  expect(starts[0]).toBeCloseTo(52, 0);
  expect(starts[1]).toBeCloseTo(223.5, 0);
  await figure.scrollIntoViewIfNeeded();
  await captureChart(page, 'energy-history-' + info.project.name);
});
