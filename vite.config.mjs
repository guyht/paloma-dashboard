import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
export default defineConfig({
  plugins: [svelte()],
  server: {
    host: '127.0.0.1',
    proxy: {
      '/signalk': {
        target: process.env.SIGNALK_ORIGIN || 'http://127.0.0.1:3001',
        ws: true,
      },
    },
  },
});
