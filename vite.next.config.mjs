import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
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
      name: 'stamp-html',
      // A redeploy must never be shadowed by a cached bundle. Stamping the asset
      // URL with the build hash makes the browser fetch the new one; without it
      // the boat kept running an older app.js while the file on disk was right.
      closeBundle() {
        const hash = createHash('sha256').update(readFileSync('public/next/build/app.js')).digest('hex').slice(0, 10);
        for (const file of ['public/index.html', 'public/index-next.html', 'public/next/index.html']) {
          try {
            const html = readFileSync(file, 'utf8');
            const stamped = html
              .replace(/app\.js(\?v=[a-f0-9]+)?/g, `app.js?v=${hash}`)
              .replace(/app\.css(\?v=[a-f0-9]+)?/g, `app.css?v=${hash}`);
            if (stamped !== html) writeFileSync(file, stamped);
          } catch {
            /* a missing entry point is a build problem, not a stamping one */
          }
        }
      }
    },
    {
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
