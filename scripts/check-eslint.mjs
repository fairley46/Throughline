import { ESLint } from 'eslint';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  baseFilesFor,
  compareBaseline,
  eslintFixMessage,
  formatBaselineErrors,
  loadBaseline,
  readBaseBaseline,
  repoRoot,
  report,
  toRepoPath,
} from './baseline.mjs';

const check = 'eslint';
const root = repoRoot();
const eslint = new ESLint({ cwd: root });
const results = await eslint.lintFiles(['.']);
const messagesByFile = new Map();

for (const result of results) {
  const file = toRepoPath(result.filePath);
  const errors = result.messages.filter((message) => message.severity === 2 && message.ruleId);
  if (errors.length > 0) messagesByFile.set(file, errors);
}

const baseline = loadBaseline();
const comparison = compareBaseline({
  currentFiles: [...messagesByFile.keys()],
  baselineEntries: baseline[check],
  baseFiles: baseFilesFor(readBaseBaseline(), check),
});

const errors = [];
const needsFix = new Set([...comparison.uncovered, ...comparison.grown]);
for (const file of [...needsFix].sort()) {
  for (const message of messagesByFile.get(file) ?? []) {
    errors.push(eslintFixMessage(file, message));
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
