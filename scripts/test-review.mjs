import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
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
console.log('Review files:', directory);
process.exitCode = result.status ?? 1;
