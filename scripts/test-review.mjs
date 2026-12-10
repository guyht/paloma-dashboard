import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Keep earlier screenshots and failure reports available when a review is rerun.
mkdirSync('test-reviews', { recursive: true });
const directory = mkdtempSync(resolve('test-reviews', 'review-'));
const snapshot = join(directory, 'workspace');
mkdirSync(snapshot);
// Playwright loads each worker's test modules when the worker starts.
const inputs = [
  'src', 'tests', 'scripts', 'public', 'index.html', 'vite.config.mjs',
  'package.json', 'package-lock.json', 'tsconfig.json', 'playwright.config.ts',
  'test-server/package.json', 'test-server/package-lock.json',
  'test-server/start.mjs', 'test-server/sensors', 'test-server/scenario',
];

function gitOutput(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : null;
}

const revision = gitOutput(['rev-parse', 'HEAD']);
const changes = gitOutput(['status', '--porcelain', '--untracked-files=all', '--', ...inputs]);
for (const entry of inputs) {
  cpSync(entry, join(snapshot, entry), { recursive: true });
}
// Hash the copied files before linking dependencies or generating build output.
const hash = createHash('sha256');
for (const file of readdirSync(snapshot, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => join(entry.parentPath, entry.name).slice(snapshot.length + 1))
  .sort()) {
  hash.update(file + '\0');
  hash.update(createHash('sha256').update(readFileSync(join(snapshot, file))).digest());
}
const provenance = {
  revision: revision ?? 'unavailable',
  sourceState: changes === null ? 'unavailable' : changes ? 'modified' : 'clean',
  snapshotSha256: hash.digest('hex'),
};
for (const entry of ['node_modules', 'test-server/node_modules']) {
  symlinkSync(resolve(entry), join(snapshot, entry), 'dir');
}
const result = spawnSync(
  'npm',
  ['test', '--', '--reporter=line,html', ...process.argv.slice(2)],
  {
    cwd: snapshot,
    stdio: 'inherit',
    env: {
      ...process.env,
      HELM_REVIEW_RUN: '1',
      HELM_REVIEW_PROVENANCE: JSON.stringify(provenance),
      HELM_EVIDENCE: join(directory, 'screenshots'),
      PLAYWRIGHT_HTML_OUTPUT_DIR: join(directory, 'report'),
      PLAYWRIGHT_HTML_OPEN: 'never',
    },
  },
);
if (result.error) console.error(result.error.message);
let status = result.status ?? 1;
if (existsSync(join(directory, 'report', 'index.html'))) {
  writeFileSync(join(directory, 'report', 'source.json'), JSON.stringify(provenance, null, 2) + '\n');
  const archive = join(directory, 'helm-review.tar.gz');
  const bundle = spawnSync(
    'tar',
    ['-czf', archive, '-C', directory, 'report'],
    {
      stdio: 'inherit',
    },
  );
  if (bundle.status === 0) console.log('Review archive:', archive);
  else {
    console.error(
      'Could not archive the review:',
      bundle.error?.message ?? bundle.status,
    );
    status ||= 1;
  }
}
console.log('Review files:', directory);
process.exitCode = status;
