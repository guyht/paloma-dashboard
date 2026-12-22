import { expect, test } from '@playwright/test';
import {
  readWatchedContacts,
  toggleWatchedContact,
} from '../src/watched-traffic';
import { captureChart, showChartControls } from './capture';

const contact = {
  id: 'vessels.urn:mrn:imo:mmsi:123456789',
  name: 'Test launch',
};

test('restore a unique list of valid locally watched identities', () => {
  expect(readWatchedContacts('corrupt')).toEqual([]);
  expect(
    readWatchedContacts(
      JSON.stringify([
        contact,
        contact,
        null,
        { id: 'invalid', name: 'Ignored' },
      ]),
    ),
  ).toEqual([contact]);
  expect(toggleWatchedContact([], contact)).toEqual([contact]);
  expect(toggleWatchedContact([contact], contact)).toEqual([]);
});

test('watch a contact locally, restore it after reload and remove it from the roster', async ({
  page,
}, info) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname.startsWith('/signalk/') &&
      request.method() !== 'GET'
    )
      writes.push(request.method());
  });
  await page.goto('/');
  await showChartControls(page);
  const panel = page.getByRole('complementary', { name: 'AIS traffic' });
  const reported = panel.getByRole('group', { name: 'Reported contacts' });
  const watch = panel.getByRole('button', {
    name: 'Watch contact',
    exact: true,
  });
  const title = panel.getByRole('heading', { name: 'Crossing simulator' });
  const summary = panel
    .locator('summary')
    .filter({ hasText: 'Watched contacts' });
  const roster = panel.getByRole('list', { name: 'Watched contacts' });
  await page.locator('.traffic-toggle').click();
  await reported.getByRole('button', { name: /Crossing simulator/ }).click();
  await expect(watch).toHaveAttribute('aria-pressed', 'false');
  await watch.click();
  await expect(watch).toHaveAttribute('aria-pressed', 'true');
  await summary.click();
  await expect(roster).toContainText('Crossing simulator');
  await expect(roster.getByText('Moving')).toBeVisible();
  await roster.scrollIntoViewIfNeeded();
  await captureChart(page, 'ais-watched-contacts-' + info.project.name);

  await page.reload();
  await showChartControls(page);
  await page.locator('.traffic-toggle').click();
  await summary.click();
  await roster
    .getByRole('button', { name: 'Crossing simulator', exact: true })
    .click();
  await expect(title).toBeVisible();
  await expect(watch).toHaveAttribute('aria-pressed', 'true');
  await roster
    .getByRole('button', { name: 'Stop watching Crossing simulator' })
    .click();
  await expect(summary).toHaveCount(0);
  await expect(watch).toHaveAttribute('aria-pressed', 'false');
  expect(writes).toEqual([]);
});
