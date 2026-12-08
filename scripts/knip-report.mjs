import { spawnSync } from 'node:child_process';
import { repoRoot } from './baseline.mjs';

const result = spawnSync('pnpm', ['exec', 'knip', '--no-progress'], {
  cwd: repoRoot(),
  stdio: 'inherit',
});

if (result.error) {
  console.error('knip failed to start. Install knip so the report can print.');
  process.exit(1);
}

if (result.status === 0) {
  console.log('knip: no findings');
  process.exit(0);
}

if (result.status === 1) {
  console.log('knip reported findings. This check is report-only and does not fail verify.');
  process.exit(0);
}

console.error('knip failed to run. Fix the knip config so the report can print.');
process.exit(result.status ?? 1);
