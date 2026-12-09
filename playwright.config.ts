import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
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
    baseURL: 'http://127.0.0.1:5174',
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: existsSync('/usr/bin/chromium')
        ? '/usr/bin/chromium'
        : undefined,
      args: ['--enable-unsafe-swiftshader'],
    },
  },
  projects: screens.map(({ name, width, height }) => ({
    name,
    use: {
      viewport: { width, height },
      hasTouch: name !== 'desktop',
      isMobile: name !== 'desktop',
    },
  })),
  webServer: [
    {
      command: 'npm --prefix test-server start',
      url: 'http://127.0.0.1:3001/signalk/v1/api/vessels/self/navigation/position',
      reuseExistingServer: true,
    },
    {
      command: 'npx --no-install vite preview --host 127.0.0.1 --port 5174 --strictPort',
      url: 'http://127.0.0.1:5174',
      reuseExistingServer: true,
    },
  ],
});
