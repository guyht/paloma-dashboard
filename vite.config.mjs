import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Vite sees the upstream MapLibre release as one module. Its two source maps
// identify the libraries already compiled into the renderer and the worker.
function mapLibreNotices() {
  const names = new Set();
  for (const entry of ['maplibre-gl', 'maplibre-gl-worker']) {
    const map = JSON.parse(readFileSync('node_modules/maplibre-gl/dist/' + entry + '.mjs.map', 'utf8'));
    for (const source of map.sources) {
      const name = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(source)?.[1];
      if (name) names.add(name);
    }
  }
  return [...names].sort().map(name => {
    const directory = 'node_modules/' + name + '/';
    const license = readdirSync(directory).find(file => /^licen[cs]e(?:\.|$)/i.test(file));
    // murmurhash-js distributes its entire MIT notice in its README.
    if (!license && name !== 'murmurhash-js') throw new Error('Missing license for ' + name);
    const body = license ? readFileSync(directory + license, 'utf8') :
      readFileSync(directory + 'README.md', 'utf8').split('## License (MIT)')[1];
    if (!body?.trim()) throw new Error('Empty license for ' + name);
    return '\n## ' + name + '\n\n' + body.trim() + '\n';
  }).join('');
}

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [
    svelte(),
    {
      name: 'offline-build-assets',
      closeBundle() {
        appendFileSync('public/build/THIRD-PARTY-LICENSES.md', mapLibreNotices());
        const files = readdirSync('public/build').filter(name => /\.(?:m?js|css)$/.test(name));
        const hash = createHash('sha256');
        const shellInputs = readdirSync('public', { recursive:true, withFileTypes:true })
          .filter(entry => entry.isFile()).map(entry => entry.parentPath + '/' + entry.name).sort();
        for (const file of shellInputs) {
          if (file !== 'public/build/shell.js') hash.update(file).update(readFileSync(file));
        }
        writeFileSync('public/build/shell.js', 'self.dashboardShellRevision = ' +
          JSON.stringify(hash.digest('hex').slice(0, 16)) + ';\nself.dashboardAssets = ' +
          JSON.stringify(files.map(name => 'build/' + name)) + ';\n');
      }
    }
  ],
  build: {
    target: 'es2022',
    emptyOutDir: true,
    outDir: 'public/build',
    license: { fileName: 'THIRD-PARTY-LICENSES.md' },
    rolldownOptions: {
      input: 'src/main.ts',
      output: {
        entryFileNames: 'dashboard.js',
        chunkFileNames: '[name]-[hash].js',
        assetFileNames: '[name][extname]'
      }
    }
  }
});
