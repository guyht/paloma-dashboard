import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'vite';
import project from '../package.json' with { type: 'json' };

// Signal K discovers webapps by package name and serves their public directory.
const destination = resolve('release');
await mkdir(destination, { recursive: true });
const stage = await mkdtemp(join(tmpdir(), 'paloma-webapp-'));
try {
  await build({ build: { outDir: join(stage, 'public') } });
  await writeFile(
    join(stage, 'package.json'),
    JSON.stringify(
      {
        name: 'paloma-dashboard',
        version: project.version,
        description: project.description,
        keywords: [
          'signalk-webapp',
          'signalk-category-instruments',
          'signalk-category-chart-plotters',
        ],
        signalk: { displayName: 'Paloma Helm' },
        files: ['public'],
      },
      null,
      2,
    ),
  );
  execFileSync(
    'npm',
    ['pack', '--ignore-scripts', '--pack-destination', destination],
    { cwd: stage, stdio: 'inherit' },
  );
} finally {
  await rm(stage, { recursive: true, force: true });
}
