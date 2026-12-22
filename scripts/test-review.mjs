import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, cpSync, existsSync, mkdtempSync, mkdirSync, openSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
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
const matrix = process.argv.includes('--matrix');
const args = process.argv.slice(2).filter(arg => arg !== '--matrix');
const projects = ['desktop', 'ipad-landscape', 'ipad-portrait', 'phone']
  .map(project => process.env.HELM_TEST_BROWSER === 'webkit' ? project + '-webkit' : project);

async function review(folder, workspace, project, slot) {
  for (const entry of ['node_modules', 'test-server/node_modules']) {
    symlinkSync(resolve(entry), join(workspace, entry), 'dir');
  }
  const logPath = join(folder, 'review.log');
  const log = project ? openSync(logPath, 'w') : undefined;
  const child = spawn(
    'npm',
    ['test', '--', '--reporter=line,html', ...args, ...(project ? ['--project=' + project] : [])],
    {
      cwd: workspace,
      stdio: log === undefined ? 'inherit' : ['ignore', log, log],
      env: {
        ...process.env,
        HELM_REVIEW_RUN: '1',
        ...(slot === undefined ? {} : { HELM_REVIEW_SLOT: String(slot) }),
        HELM_REVIEW_PROVENANCE: JSON.stringify(provenance),
        HELM_EVIDENCE: join(folder, 'screenshots'),
        PLAYWRIGHT_HTML_OUTPUT_DIR: join(folder, 'report'),
        PLAYWRIGHT_HTML_OPEN: 'never',
      },
    },
  );
  if (log !== undefined) closeSync(log);
  const status = await new Promise(resolveStatus => {
    child.on('error', error => {
      console.error(error.message);
      resolveStatus(1);
    });
    child.on('close', code => resolveStatus(code ?? 1));
  });
  const report = join(folder, 'report');
  if (existsSync(join(report, 'index.html')))
    writeFileSync(join(report, 'source.json'), JSON.stringify(provenance, null, 2) + '\n');
  if (project) console.log(project, status === 0 ? 'passed' : 'failed', logPath);
  return status;
}

let status;
if (matrix) {
  const lanes = Number(process.env.HELM_MATRIX_LANES ?? 2);
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > projects.length)
    throw Error('HELM_MATRIX_LANES must be an integer from 1 to 4');
  let next = 0;
  const runs = new Array(projects.length);
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (next < projects.length) {
      const slot = next++;
      const project = projects[slot];
      const folder = join(directory, project);
      const workspace = join(folder, 'workspace');
      mkdirSync(folder);
      cpSync(snapshot, workspace, { recursive: true });
      runs[slot] = await review(folder, workspace, project, slot);
    }
  }));
  status = runs.find(code => code !== 0) ?? 0;
} else {
  status = await review(directory, snapshot);
}
const reports = (matrix ? projects.map(project => join(project, 'report')) : ['report'])
  .filter(report => existsSync(join(directory, report, 'index.html')));
if (reports.length) {
  const archive = join(directory, 'helm-review.tar.gz');
  const bundle = spawnSync(
    'tar',
    ['-czf', archive, '-C', directory, ...reports],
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
