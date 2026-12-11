import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
const webkit = process.env.HELM_TEST_BROWSER === 'webkit';
const review = process.env.HELM_REVIEW_RUN === '1';
const reviewSlot = Number(process.env.HELM_REVIEW_SLOT ?? 0);
if (review && (!Number.isInteger(reviewSlot) || reviewSlot < 0 || reviewSlot > 7)) {
  throw Error('HELM_REVIEW_SLOT must be an integer from 0 to 7');
}
const serverPort = review ? 3014 + reviewSlot : 3003;
const previewPort = review ? 5186 + reviewSlot : 5176;
const serverOrigin = 'http://127.0.0.1:' + serverPort;
const previewOrigin = 'http://127.0.0.1:' + previewPort;
const screens = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ipad-landscape', width: 1024, height: 768 },
  { name: 'ipad-portrait', width: 768, height: 1024 },
  { name: 'phone', width: 390, height: 844 },
];
export default defineConfig({
  metadata: process.env.HELM_REVIEW_PROVENANCE
    ? JSON.parse(process.env.HELM_REVIEW_PROVENANCE)
    : {},
  testDir: './tests',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: previewOrigin,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    browserName: webkit ? 'webkit' : 'chromium',
    launchOptions: webkit
      ? {}
      : {
          executablePath: existsSync('/usr/bin/chromium')
            ? '/usr/bin/chromium'
            : undefined,
          args: ['--enable-unsafe-swiftshader'],
        },
  },
  projects: screens.map(({ name, width, height }) => ({
    name: webkit ? name + '-webkit' : name,
    use: {
      viewport: { width, height },
      hasTouch: name !== 'desktop',
      isMobile: name !== 'desktop',
    },
  })),
  webServer: [
    {
      command: 'npm --prefix test-server start',
      env: {
        PORT: String(serverPort),
        TCPSTREAMPORT: review ? String(8420 + reviewSlot) : '8378',
        NMEA0183PORT: review ? String(10200 + reviewSlot) : '10113',
      },
      url: serverOrigin + '/signalk/v1/api/vessels/self/navigation/position',
      reuseExistingServer: false,
    },
    {
      env: { SIGNALK_ORIGIN: serverOrigin },
      command:
        'node node_modules/vite/bin/vite.js preview --outDir dist-test --host 127.0.0.1 --port ' + previewPort + ' --strictPort --bypass-lock',
      url: previewOrigin,
      reuseExistingServer: false,
    },
  ],
});
