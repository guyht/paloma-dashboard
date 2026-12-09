import { copyFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

// The rewrite builds beside the live helm: /paloma-dashboard/next/ can be opened
// on the boat while /paloma-dashboard/ stays the working fallback.
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [
    tailwindcss(),
    svelte(),
    {
      // MapLibre renders every source through its worker. Vite does not emit it
      // as an asset, so it has to be copied or the map paints nothing at all -
      // which is exactly what the blank chart was.
      name: 'maplibre-worker',
      closeBundle() {
        copyFileSync('node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', 'public/next/build/maplibre-gl-worker.mjs');
      }
    }
  ],
  build: {
    target: 'es2022',
    emptyOutDir: true,
    outDir: 'public/next/build',
    rolldownOptions: {
      input: 'src/next/main.ts',
      output: { entryFileNames: 'app.js', chunkFileNames: '[name]-[hash].js', assetFileNames: 'app[extname]' }
    }
  }
});
