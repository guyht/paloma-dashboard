import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { offlineShell } from './scripts/offline-shell.mjs';
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  plugins: [tailwindcss(), svelte(), offlineShell()],
  server: {
    host: '127.0.0.1',
    proxy: {
      '/plugins/hoekens-anchor-alarm':
        process.env.SIGNALK_ORIGIN || 'http://127.0.0.1:3001',
      '/weather/': {
        target:
          process.env.WEATHER_ORIGIN ||
          process.env.SIGNALK_ORIGIN ||
          'http://127.0.0.1:3001',
        rewrite: (path) => '/plugins/paloma-test-sensors' + path,
      },
      '/signalk': {
        target: process.env.SIGNALK_ORIGIN || 'http://127.0.0.1:3001',
        ws: true,
      },
    },
  },
});