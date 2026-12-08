import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  baseFilesFor,
  compareBaseline,
  formatBaselineErrors,
  loadBaseline,
  prettierFixMessage,
  readBaseBaseline,
  repoRoot,
  report,
} from './baseline.mjs';

const check = 'prettier';
const root = repoRoot();

function runPrettier() {
  try {
    return {
      status: 0,
      stdout: execFileSync(
        'pnpm',
        ['exec', 'prettier', '.', '--list-different', '--ignore-unknown'],
        { cwd: root, encoding: 'utf8' },
      ),
      stderr: '',
    };
  } catch (error) {
    return {
      status: error && error.status ? error.status : 1,
      stdout: String(error && error.stdout ? error.stdout : ''),
      stderr: String(error && error.stderr ? error.stderr : ''),
    };
  }
}

const prettierRun = runPrettier();
if (prettierRun.status !== 0 && prettierRun.status !== 1) {
  console.error('Prettier could not check the tree. Fix the Prettier config or the file it names.');
  if (prettierRun.stderr.trim()) console.error(prettierRun.stderr.trim());
  process.exit(prettierRun.status || 1);
}
const stdout = prettierRun.stdout;

const currentFiles = stdout
  .split('\n')
  .map((line) => line.trim().replace(/^\.\//, ''))
  .filter(Boolean);

const baseline = loadBaseline();
const comparison = compareBaseline({
  currentFiles,
  baselineEntries: baseline[check],
  baseFiles: baseFilesFor(readBaseBaseline(), check),
});

const errors = [];
for (const file of [...new Set([...comparison.uncovered, ...comparison.grown])].sort()) {
  if (currentFiles.includes(file)) errors.push(prettierFixMessage(file));
}
errors.push(...formatBaselineErrors(check, comparison));

for (const entry of baseline[check]) {
  if (typeof entry.file === 'string' && !existsSync(resolve(root, entry.file))) {
    errors.push(
      `Remove ${entry.file} from the ${check} baseline in quality/baseline.json. That path does not exist, and the baseline only shrinks.`,
    );
  }
}

report(check, errors);
