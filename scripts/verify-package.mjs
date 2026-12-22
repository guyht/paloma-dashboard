import { chromium, expect } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import project from '../package.json' with { type: 'json' };

const stage = await mkdtemp(join(tmpdir(), 'paloma-install-'));
const origin = 'http://127.0.0.1:3012';
let server, exited, browser;
try {
  execFileSync('tar', [
    '-xzf',
    'release/paloma-dashboard-' + project.version + '.tgz',
    '-C',
    stage,
  ]);
  server = spawn(process.execPath, ['test-server/start.mjs'], {
    env: {
      ...process.env,
      PORT: '3012',
      TCPSTREAMPORT: '8392',
      NMEA0183PORT: '10122',
      PALOMA_WEBAPP_DIR: join(stage, 'package'),
    },
    stdio: 'inherit',
  });
  exited = once(server, 'exit');
  await expect
    .poll(
      async () => {
        if (server.exitCode !== null) throw Error('Installation server exited');
        return fetch(origin + '/paloma-dashboard/')
          .then((r) => r.ok)
          .catch(() => false);
      },
      { timeout: 30000 },
    )
    .toBe(true);
  browser = await chromium.launch({
    executablePath: existsSync('/usr/bin/chromium')
      ? '/usr/bin/chromium'
      : undefined,
    args: ['--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage();
  await page.goto(origin + '/paloma-dashboard/');
  await expect(page.locator('.chart')).toHaveAttribute('data-ready', 'true', {
    timeout: 15000,
  });
  await expect(
    page.locator('[data-path="navigation.speedOverGround"] .reading b'),
  ).toHaveText(/^\d+\.\d$/);
  const appUrl = origin + '/paloma-dashboard/';
  const manifest = await page
    .locator('link[rel="manifest"]')
    .evaluate(async (element) => (await fetch(element.href)).json());
  expect(new URL(manifest.start_url, appUrl).href).toBe(appUrl);
  expect(manifest.display).toBe('standalone');
  await expect
    .poll(
      () => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL),
      {
        timeout: 15000,
      },
    )
    .toBe(appUrl + 'helm-sw.js');
  const cached = await page.evaluate(async () => {
    const name = (await caches.keys()).find((key) =>
      key.startsWith('paloma-shell:'),
    );
    return (await (await caches.open(name)).keys()).map(
      (request) => new URL(request.url).pathname,
    );
  });
  expect(cached).toContain('/paloma-dashboard/index.html');
  expect(cached.every((path) => path.startsWith('/paloma-dashboard/'))).toBe(
    true,
  );
  const context = page.context();
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const connection = page.locator('.status-bar .signal');
  await expect(connection).toContainText('Signal K · Disconnected');
  await expect(
    page.locator('[data-path="navigation.speedOverGround"] .reading b'),
  ).toHaveText('—');
  await page.evaluate(async () => {
    const response = await fetch('/signalk/v1/api/self').catch(() => null);
    if (response?.ok) throw new Error('Unexpected offline vessel identity');
  });
  await context.setOffline(false);
  await expect(connection).toContainText('Signal K · Connected', {
    timeout: 15000,
  });
  await expect(
    page.locator('[data-path="navigation.speedOverGround"] .reading b'),
  ).toHaveText(/^\d+\.\d$/);
  console.log(
    'Installed Signal K webapp rendered live data, reopened offline, and reconnected.',
  );
} finally {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null)
    server.kill('SIGTERM');
  await exited;
  await rm(stage, { recursive: true, force: true });
}
