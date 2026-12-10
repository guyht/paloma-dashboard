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
  console.log(
    'Installed Signal K webapp rendered the coastline and live vessel speed.',
  );
} finally {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null)
    server.kill('SIGTERM');
  await exited;
  await rm(stage, { recursive: true, force: true });
}
