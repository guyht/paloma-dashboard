import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

// Keep the worker's cache in step with Vite's content-hashed assets and app icons.
export function offlineShell() {
  return {
    name: 'paloma-offline-shell',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_options, bundle) {
      const manifest = new URL('../public/helm.webmanifest', import.meta.url);
      const worker = await readFile(
        new URL('./shell-worker.js', import.meta.url),
        'utf8',
      );
      const publicFiles = [
        'helm.webmanifest',
        'helm-180.png',
        'helm-192.png',
        'helm-512.png',
      ];
      const assets = Object.keys(bundle)
        .filter((path) => path.startsWith('assets/'))
        .sort();
      const files = ['index.html', ...publicFiles, ...assets];
      const hash = createHash('sha256')
        .update(worker)
        .update(JSON.stringify(files));
      hash.update(bundle['index.html'].source);
      for (const file of publicFiles)
        hash.update(await readFile(new URL(file, manifest)));
      const revision = hash.digest('hex').slice(0, 16);
      this.emitFile({
        type: 'asset',
        fileName: 'helm-sw.js',
        source:
          'const SHELL_REVISION = ' +
          JSON.stringify(revision) +
          ';\nconst SHELL_FILES = ' +
          JSON.stringify(files) +
          ';\n' +
          worker,
      });
    },
  };
}
