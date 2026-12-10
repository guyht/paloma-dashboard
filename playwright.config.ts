import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
const webkit = process.env.HELM_TEST_BROWSER === 'webkit';
const screens = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ipad-landscape', width: 1024, height: 768 },
  { name: 'ipad-portrait', width: 768, height: 1024 },
  { name: 'phone', width: 390, height: 844 },
];
export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: 'http://127.0.0.1:5176',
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
      env: { PORT: '3003', TCPSTREAMPORT: '8378', NMEA0183PORT: '10113' },
      url: 'http://127.0.0.1:3003/signalk/v1/api/vessels/self/navigation/position',
      reuseExistingServer: false,
    },
    {
      env: { SIGNALK_ORIGIN: 'http://127.0.0.1:3003' },
      command:
        'node node_modules/vite/bin/vite.js preview --outDir dist-test --host 127.0.0.1 --port 5176 --strictPort --bypass-lock',
      url: 'http://127.0.0.1:5176',
      reuseExistingServer: false,
    },
  ],
});
