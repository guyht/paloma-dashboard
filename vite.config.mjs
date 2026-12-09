import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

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
    tailwindcss(),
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
        const revision = hash.digest('hex').slice(0, 16);
        // Build stamp: proof that the page the browser opened actually ran this
        // bundle. Deployment receipts hash files on disk; this is read from the
        // live page's own environment (window.__PALOMA_BUILD__), so a release
        // that ships dashboard.js without an entry point that loads it cannot
        // pass verification.
        const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
        let commit = process.env.GIT_COMMIT || '';
        if (!commit) {
          try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD']).toString().trim(); }
          catch { commit = 'unknown'; }
        }
        const stamp = { version, commit, shell: revision, built: new Date().toISOString() };
        writeFileSync('public/build/dashboard.js',
          'self.__PALOMA_BUILD__=' + JSON.stringify(stamp) + ';\n' +
          readFileSync('public/build/dashboard.js', 'utf8'));
        writeFileSync('public/build/stamp.json', JSON.stringify(stamp, null, 2) + '\n');
        writeFileSync('public/build/shell.js', 'self.dashboardShellRevision = ' +
          JSON.stringify(revision) + ';\nself.dashboardAssets = ' +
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
