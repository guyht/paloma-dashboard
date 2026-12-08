import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

// The rewrite builds beside the live helm: /paloma-dashboard/next/ can be opened
// on the boat while /paloma-dashboard/ stays the working fallback.
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [tailwindcss(), svelte()],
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
