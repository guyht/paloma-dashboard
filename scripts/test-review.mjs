import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

// Keep earlier screenshots and failure reports available when a review is rerun.
mkdirSync('test-reviews', { recursive: true });
const directory = mkdtempSync(join('test-reviews', 'review-'));
const result = spawnSync(
  'npm',
  ['test', '--', '--reporter=line,html', ...process.argv.slice(2)],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      HELM_EVIDENCE: join(directory, 'screenshots'),
      PLAYWRIGHT_HTML_OUTPUT_DIR: join(directory, 'report'),
      PLAYWRIGHT_HTML_OPEN: 'never',
    },
  },
);
if (result.error) console.error(result.error.message);
let status = result.status ?? 1;
if (existsSync(join(directory, 'report', 'index.html'))) {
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
