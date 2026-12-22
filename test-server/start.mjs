import { cp, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Give each test run a fresh voyage and keep server-generated state outside the project.
const root = fileURLToPath(new URL('.', import.meta.url));
const data = await mkdtemp(join(tmpdir(), 'paloma-signalk-'));
try {
  await cp(join(root, 'scenario'), data, { recursive: true });
  await mkdir(join(data, 'node_modules'));
  await symlink(
    join(root, 'sensors'),
    join(data, 'node_modules/paloma-test-sensors'),
  );
  if (process.env.PALOMA_WEBAPP_DIR) {
    await symlink(
      process.env.PALOMA_WEBAPP_DIR,
      join(data, 'node_modules/paloma-dashboard'),
    );
  }
  await mkdir(join(data, 'node_modules/@signalk'));
  await symlink(
    join(root, 'node_modules/@signalk/charts-plugin'),
    join(data, 'node_modules/@signalk/charts-plugin'),
  );
  await symlink(
    join(root, 'node_modules/signalk-voyage-simulator'),
    join(data, 'node_modules/signalk-voyage-simulator'),
  );
  await symlink(
    join(root, 'node_modules/hoekens-anchor-alarm'),
    join(data, 'node_modules/hoekens-anchor-alarm'),
  );
  await symlink(
    join(root, 'node_modules/@signalk/resources-provider'),
    join(data, 'node_modules/@signalk/resources-provider'),
  );
  const server = spawn(
    process.execPath,
    [join(root, 'node_modules/signalk-server/bin/signalk-server'), '-c', data],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        PORT: process.env.PORT || '3001',
        TCPSTREAMPORT: process.env.TCPSTREAMPORT || '8376',
        NMEA0183PORT: process.env.NMEA0183PORT || '10111',
      },
    },
  );
  process.once('SIGTERM', () => server.kill('SIGTERM'));
  process.once('SIGINT', () => server.kill('SIGINT'));
  process.exitCode = await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
} finally {
  await rm(data, { recursive: true, force: true });
}
