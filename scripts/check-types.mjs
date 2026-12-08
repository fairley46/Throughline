import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  baseFilesFor,
  compareBaseline,
  formatBaselineErrors,
  loadBaseline,
  quotedName,
  readBaseBaseline,
  repoRoot,
  report,
  typescriptFixMessage,
  typescriptUnusedFixMessage,
} from './baseline.mjs';

const check = 'typescriptUnused';
const root = repoRoot();
const unusedCodes = new Set(['TS6133', 'TS6192', 'TS6196', 'TS6198', 'TS6199']);

function runTsc() {
  try {
    return {
      status: 0,
      stdout: execFileSync(
        'pnpm',
        ['exec', 'tsc', '-p', 'packages/core/tsconfig.tests.json', '--pretty', 'false', '--noEmit'],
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

const typecheck = runTsc();
const stdout = typecheck.stdout;
const stderr = typecheck.stderr;
const status = typecheck.status;

const diagnostics = [];
for (const line of `${stdout}\n${stderr}`.split('\n')) {
  const match = /^(.+)\((\d+),\d+\): error (TS\d+): (.+)$/.exec(line.trim());
  if (!match) continue;
  diagnostics.push({
    file: match[1].replace(/^\.\//, ''),
    line: Number(match[2]),
    code: match[3],
    message: match[4],
  });
}

if (status !== 0 && diagnostics.length === 0) {
  console.error(
    'Typecheck failed before it reported a file. Fix the TypeScript config so test files are typechecked.',
  );
  if (stderr.trim()) console.error(stderr.trim());
  if (stdout.trim()) console.error(stdout.trim());
  process.exit(status || 1);
}

const unusedByFile = new Map();
const errors = [];
for (const diagnostic of diagnostics) {
  if (!unusedCodes.has(diagnostic.code)) {
    errors.push(typescriptFixMessage(diagnostic.file, diagnostic.line, diagnostic.message));
    continue;
  }
  const list = unusedByFile.get(diagnostic.file) ?? [];
  list.push(diagnostic);
  unusedByFile.set(diagnostic.file, list);
}

const baseline = loadBaseline();
const comparison = compareBaseline({
  currentFiles: [...unusedByFile.keys()],
  baselineEntries: baseline[check],
  baseFiles: baseFilesFor(readBaseBaseline(), check),
});

const needsFix = new Set([...comparison.uncovered, ...comparison.grown]);
for (const file of [...needsFix].sort()) {
  for (const diagnostic of unusedByFile.get(file) ?? []) {
    const name = quotedName(diagnostic.message) ?? 'the unused declaration';
    errors.push(typescriptUnusedFixMessage(file, diagnostic.line, name, diagnostic.code));
  }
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
