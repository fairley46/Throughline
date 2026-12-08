import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BASELINE_PATH = 'quality/baseline.json';
export const CHECKS = ['eslint', 'prettier', 'typescriptUnused'];
const MIN_REASON = 20;

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function repoRoot() {
  return rootDir;
}

export function toRepoPath(filePath) {
  const rel = relative(rootDir, filePath);
  const normalized = (rel.startsWith('..') ? filePath : rel).split(sep).join('/');
  return normalized.replace(/^\.\//, '');
}

export function quotedName(text) {
  const match = /'([^']+)'/.exec(text);
  return match ? match[1] : null;
}

export function isFatalLintMessage(message) {
  return Boolean(message.fatal) || (message.severity === 2 && !message.ruleId);
}

export function ruleLintErrors(messages) {
  return messages.filter((message) => message.severity === 2 && message.ruleId && !message.fatal);
}

export function eslintFixMessage(file, message) {
  const where = `${file}:${message.line ?? 1}`;
  const rule = message.ruleId;
  if (message.fatal || !rule) {
    return `Fix the syntax error in ${where} so ESLint can parse the file: ${message.message}`;
  }
  if (rule === '@typescript-eslint/no-unused-vars' || rule === 'no-unused-vars') {
    const name = quotedName(message.message) ?? 'the unused name';
    return `Remove the unused local or import '${name}' in ${where}, or prefix an intentional unused argument with _.`;
  }
  if (rule === 'eslint-comments/require-description') {
    return `Add a description to the eslint-disable comment in ${where} explaining why the rule is turned off.`;
  }
  if (rule === '@typescript-eslint/ban-ts-comment') {
    return `Add a description to the @ts-expect-error or @ts-ignore comment in ${where} naming the type error it covers.`;
  }
  return `Fix ${rule ?? 'the lint error'} in ${where}: ${message.message}`;
}

export function prettierFixMessage(file) {
  return `Format ${file} with \`pnpm exec prettier --write ${file}\`.`;
}

export function typescriptUnusedFixMessage(file, line, name, code) {
  if (code === 'TS6192' || code === 'TS6196' || code === 'TS6198') {
    return `Remove the unused type or import '${name}' in ${file}:${line}.`;
  }
  return `Remove the unused local or parameter '${name}' in ${file}:${line}, or prefix it with _ if the signature has to keep it.`;
}

export function typescriptFixMessage(file, line, message) {
  return `Fix the type error in ${file}:${line}: ${message}`;
}

/**
 * Structural baseline comparison. `baseFiles === null` means the git base has
 * no baseline yet, so this change may establish one. After that the file set
 * may only shrink.
 */
export function compareBaseline({ currentFiles, baselineEntries, baseFiles }) {
  const duplicates = [];
  const missingReason = [];
  const seen = new Set();
  for (const entry of baselineEntries) {
    const file = entry && typeof entry.file === 'string' ? entry.file : '';
    if (!file || file.startsWith('/') || file.includes('..')) {
      missingReason.push(file || '(missing path)');
      continue;
    }
    if (seen.has(file)) duplicates.push(file);
    seen.add(file);
    if (typeof entry.reason !== 'string' || entry.reason.trim().length < MIN_REASON) {
      missingReason.push(file);
    }
  }

  const baseline = new Set(baselineEntries.map((entry) => entry.file).filter(Boolean));
  const current = new Set(currentFiles);
  const uncovered = [...current].filter((file) => !baseline.has(file)).sort();
  const stale = [...baseline].filter((file) => !current.has(file)).sort();
  const grown =
    baseFiles === null ? [] : [...baseline].filter((file) => !new Set(baseFiles).has(file)).sort();

  return { duplicates, missingReason, uncovered, stale, grown };
}

export function formatBaselineErrors(check, comparison) {
  const lines = [];
  for (const file of comparison.duplicates) {
    lines.push(`List ${file} once in the ${check} baseline in ${BASELINE_PATH}.`);
  }
  for (const file of comparison.missingReason) {
    lines.push(
      `Add a reason for ${file} in the ${check} baseline in ${BASELINE_PATH}. Name the existing violation this entry grandfathers.`,
    );
  }
  for (const file of comparison.uncovered) {
    lines.push(
      `Do not add ${file} to the ${check} baseline in ${BASELINE_PATH}; the baseline only shrinks.`,
    );
  }
  for (const file of comparison.stale) {
    lines.push(
      `Remove ${file} from the ${check} baseline in ${BASELINE_PATH}. It has no remaining violations, and the baseline only shrinks.`,
    );
  }
  for (const file of comparison.grown) {
    lines.push(
      `The ${check} baseline added ${file}. Delete that entry from ${BASELINE_PATH} and fix the source. The baseline only shrinks.`,
    );
  }
  return lines;
}

export function loadBaseline() {
  const text = readFileSync(resolve(rootDir, BASELINE_PATH), 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(
      `Fix ${BASELINE_PATH}: it is not valid JSON, so the baseline cannot be enforced.`,
    );
  }
  for (const check of CHECKS) {
    if (!Array.isArray(parsed[check])) {
      throw new Error(`Add a ${check} array to ${BASELINE_PATH}.`);
    }
  }
  return parsed;
}

function gitRef() {
  const ref = process.env.BASELINE_GIT_REF || 'origin/main';
  if (!/^[A-Za-z0-9_./-]+$/.test(ref)) {
    throw new Error('Set BASELINE_GIT_REF to a branch or commit name without spaces.');
  }
  return ref;
}

function refExists(ref) {
  const spec = ref === 'origin/main' ? 'origin/main' : `${ref}^{commit}`;
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', spec], {
      cwd: rootDir,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function originMainResolves() {
  return refExists('origin/main');
}

function isShallowRepository() {
  const text = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
    cwd: rootDir,
    encoding: 'utf8',
  }).trim();
  return text === 'true';
}

export function fetchMainArgs(shallow) {
  if (shallow) return ['fetch', '--depth=1', 'origin', 'main'];
  return ['fetch', 'origin', 'main'];
}

function defaultGit() {
  return {
    originMainResolves,
    fetchMain() {
      execFileSync('git', fetchMainArgs(isShallowRepository()), {
        cwd: rootDir,
        stdio: 'inherit',
      });
    },
    refExists,
    show(spec) {
      return execFileSync('git', ['show', spec], {
        cwd: rootDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    },
  };
}

export function readBaseBaseline(git = defaultGit()) {
  const ref = gitRef();
  if (ref === 'origin/main' && !git.originMainResolves()) {
    try {
      git.fetchMain();
    } catch (error) {
      const stderr = String(error && error.stderr ? error.stderr : '');
      throw new Error(
        `Fetch origin/main so the baseline can be compared. The baseline only shrinks, and a stale main would let new entries pass. ${stderr.trim()}`,
        { cause: error },
      );
    }
  }
  if (!git.refExists(ref)) {
    throw new Error(
      `Fetch ${ref} so the baseline can be compared. The baseline only shrinks, and verify needs that ref.`,
    );
  }
  try {
    const text = git.show(`${ref}:${BASELINE_PATH}`);
    return JSON.parse(text);
  } catch (error) {
    const stderr = String(error && error.stderr ? error.stderr : '');
    if (stderr.includes('does not exist') || stderr.includes('not in')) return null;
    throw new Error(
      `Could not read ${BASELINE_PATH} from ${ref}. The baseline only shrinks, so verify needs that copy. ${stderr.trim()}`,
      { cause: error },
    );
  }
}

export function baseFilesFor(base, check) {
  if (base === null) return null;
  const entries = base[check];
  if (!Array.isArray(entries)) return [];
  return entries.map((entry) => entry.file).filter((file) => typeof file === 'string');
}

export function report(check, errors) {
  if (errors.length === 0) {
    console.log(`${check}: ok`);
    return;
  }
  for (const error of errors) console.error(error);
  console.error(`${check} failed with ${errors.length} problem(s).`);
  process.exit(1);
}
