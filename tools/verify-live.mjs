#!/usr/bin/env node
// Prove a deployment from the page the user actually opens.
//
// A hash of build/dashboard.js on disk proves the file was copied, not that the
// served index.html loads it — the classic failure is a package holding a
// byte-perfect bundle that no <script>/entry references, while every on-disk
// receipt says "verified live". This tool reads the build stamp out of the live
// page's own environment and asserts the shell rendered and a chart canvas
// exists, so a release can only pass by executing the build it shipped.
//
// Usage:
//   node tools/verify-live.mjs --url=https://paloma.manee-beaufort.ts.net:3000/paloma-dashboard/ \
//        [--expect-commit=<sha>] [--expect-version=<x.y.z>] [--html-dir=public] [--require-canvas]
//
// Exit code 0 only when every check passes.

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';

const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));

const url = args.url;
if (!url) {
  console.error('verify-live: --url is required');
  process.exit(2);
}

const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const failures = [];
const receipt = { url, checkedAt: new Date().toISOString() };

const browser = await chromium.launch();
const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1024, height: 768 } });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
page.on('pageerror', e => consoleErrors.push('pageerror: ' + e.message.slice(0, 200)));

try {
  const response = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
  receipt.status = response?.status();
  // Give the app time to boot its module graph and draw.
  await page.waitForFunction(() => typeof window.__PALOMA_BUILD__ === 'object' && window.__PALOMA_BUILD__
    || document.querySelector('[role=alert]')?.textContent?.startsWith('Dashboard startup failed'), null, { timeout: 30000 })
    .catch(() => {});
  await page.waitForTimeout(1500);

  // --- served HTML: the entry actually names the build -----------------------
  const html = await page.content();
  const served = await context.request.get(url);
  const servedHtml = await served.text();
  receipt.servedBytes = servedHtml.length;
  const entryRefs = [...servedHtml.matchAll(/<script[^>]*src=["']([^"']+)["']/g)].map(m => m[1]);
  const preloads = [...servedHtml.matchAll(/<link[^>]*rel=["']modulepreload["'][^>]*href=["']([^"']+)["']/g)].map(m => m[1]);
  receipt.entryRefs = entryRefs;
  receipt.modulepreloads = preloads;
  receipt.dashboardRefs = (servedHtml.match(/build\/dashboard\.js/g) || []).length;
  if (receipt.dashboardRefs < 1) failures.push('served HTML does not name build/dashboard.js (grep count 0)');
  if (!entryRefs.includes('startup.js')) failures.push('served HTML has no module entry startup.js');

  if (args['html-dir']) {
    const local = readFileSync(args['html-dir'] + '/index.html');
    receipt.servedHtmlSha256 = sha256(servedHtml);
    receipt.repoHtmlSha256 = sha256(local);
    if (sha256(servedHtml) !== sha256(local)) {
      failures.push('served index.html is not the repo index.html (deployed HTML drifted from source)');
    }
  }

  // --- runtime: the build stamp, read from the live page ---------------------
  const state = await page.evaluate(() => {
    const canvases = [...document.querySelectorAll('canvas')].map(c => {
      const r = c.getBoundingClientRect();
      let painted = null;
      try {
        const ctx = c.getContext('2d');
        if (ctx && c.width && c.height) {
          const data = ctx.getImageData(0, 0, Math.min(c.width, 64), Math.min(c.height, 64)).data;
          painted = data.some((v, i) => i % 4 === 3 && v > 0);
        }
      } catch { painted = null; }
      return { id: c.id || c.className || 'canvas', w: c.width, h: c.height, boxW: Math.round(r.width), boxH: Math.round(r.height), painted };
    });
    return {
      build: window.__PALOMA_BUILD__ || null,
      shellRevision: self.dashboardShellRevision || null,
      wordmark: document.getElementById('appTitle')?.textContent?.trim() || null,
      modeSwitch: !!document.getElementById('modeSwitch'),
      startupAlert: document.querySelector('[role=alert]')?.textContent?.startsWith('Dashboard startup failed')
        ? document.querySelector('[role=alert]').textContent : null,
      canvases,
      textLength: document.body?.innerText.length ?? 0,
    };
  });
  Object.assign(receipt, {
    build: state.build,
    shellRevision: state.shellRevision,
    wordmark: state.wordmark,
    modeSwitch: state.modeSwitch,
    canvases: state.canvases,
    startupAlert: state.startupAlert,
    textLength: state.textLength,
    consoleErrors: consoleErrors.slice(0, 5),
  });

  if (!state.build) failures.push('window.__PALOMA_BUILD__ is absent — the served page did not execute the build');
  if (state.startupAlert) failures.push('startup failed: ' + state.startupAlert);
  if (!state.wordmark || !/PALOMA/.test(state.wordmark)) failures.push('wordmark missing: got ' + JSON.stringify(state.wordmark));
  if (!state.modeSwitch) failures.push('mode switch (#modeSwitch) missing — legacy shell is being served');
  if (args['expect-commit'] && state.build?.commit !== args['expect-commit']) {
    failures.push(`stamp commit ${state.build?.commit} != expected ${args['expect-commit']}`);
  }
  if (args['expect-version'] && state.build?.version !== args['expect-version']) {
    failures.push(`stamp version ${state.build?.version} != expected ${args['expect-version']}`);
  }
  if (args['require-canvas']) {
    const drawn = state.canvases.filter(c => c.w > 0 && c.h > 0 && c.boxW > 0);
    if (!drawn.length) failures.push('no chart canvas in the live DOM');
    else {
      // A WebGL canvas cannot be read back through getContext('2d'), and a
      // screenshot of an element is the only honest "is anything drawn" test.
      // Count distinct colours in the rendered pixels: a blank canvas has one.
      let painted = false;
      let distinct = 0;
      try {
        const shot = await page.locator('canvas').first().screenshot({ timeout: 10000 });
        const { PNG } = await import('pngjs');
        const png = PNG.sync.read(shot);
        const seen = new Set();
        for (let i = 0; i < png.data.length; i += 4) {
          seen.add((png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2]);
          if (seen.size > 24) break;
        }
        distinct = seen.size;
        painted = distinct > 8;
      } catch (error) {
        failures.push('canvas screenshot failed: ' + error.message.slice(0, 120));
      }
      receipt.canvasDistinctColours = distinct;
      if (!painted) failures.push('chart canvas present but flat (' + distinct + ' distinct colours)');
    }
  }
} catch (error) {
  failures.push('verification error: ' + error.message);
} finally {
  await browser.close();
}

receipt.pass = failures.length === 0;
receipt.failures = failures;
console.log(JSON.stringify(receipt, null, 2));
process.exit(failures.length ? 1 : 0);
