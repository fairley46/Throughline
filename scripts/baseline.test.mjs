import { describe, expect, it } from 'vitest';
import eslintConfig from '../eslint.config.js';
import {
  compareBaseline,
  eslintFixMessage,
  formatBaselineErrors,
  fetchMainArgs,
  isFatalLintMessage,
  prettierFixMessage,
  readBaseBaseline,
  ruleLintErrors,
  typescriptUnusedFixMessage,
} from './baseline.mjs';

const reason = 'Existing violation grandfathered until the file is fixed.';

describe('baseline only shrinks', () => {
  it('names the fix for an unused local and refuses a new baseline entry', () => {
    const comparison = compareBaseline({
      currentFiles: ['packages/core/src/diagnostics.ts'],
      baselineEntries: [],
      baseFiles: [],
    });
    const lines = [
      eslintFixMessage('packages/core/src/diagnostics.ts', {
        line: 4,
        ruleId: '@typescript-eslint/no-unused-vars',
        message: "'unusedLocalForProof' is defined but never used.",
      }),
      ...formatBaselineErrors('eslint', comparison),
    ];
    expect(lines.join('\n')).toContain(
      "Remove the unused local or import 'unusedLocalForProof' in packages/core/src/diagnostics.ts:4",
    );
    expect(lines.join('\n')).toContain('the baseline only shrinks');
  });

  it('names the fix for an eslint-disable with no description', () => {
    const text = eslintFixMessage('packages/core/src/diagnostics.ts', {
      line: 2,
      ruleId: 'eslint-comments/require-description',
      message: 'Unexpected undescribed directive comment.',
    });
    expect(text).toBe(
      'Add a description to the eslint-disable comment in packages/core/src/diagnostics.ts:2 explaining why the rule is turned off.',
    );
  });

  it('names the fix for a ts-comment without a description', () => {
    const text = eslintFixMessage('packages/core/src/model.ts', {
      line: 9,
      ruleId: '@typescript-eslint/ban-ts-comment',
      message: 'Include a description after the @ts-expect-error directive.',
    });
    expect(text).toContain('Add a description to the @ts-expect-error or @ts-ignore comment');
    expect(text).toContain('packages/core/src/model.ts:9');
  });

  it('requires a reason and a single entry per file', () => {
    const comparison = compareBaseline({
      currentFiles: ['a.ts'],
      baselineEntries: [
        { file: 'a.ts', reason: 'too short' },
        { file: 'a.ts', reason },
      ],
      baseFiles: ['a.ts'],
    });
    const text = formatBaselineErrors('eslint', comparison).join('\n');
    expect(text).toContain('Add a reason for a.ts');
    expect(text).toContain('List a.ts once');
  });

  it('tells you to delete a stale entry', () => {
    const comparison = compareBaseline({
      currentFiles: [],
      baselineEntries: [{ file: 'old.ts', reason }],
      baseFiles: ['old.ts'],
    });
    const text = formatBaselineErrors('prettier', comparison).join('\n');
    expect(text).toContain('Remove old.ts from the prettier baseline');
    expect(text).toContain('the baseline only shrinks');
  });

  it('rejects a new file after the baseline exists', () => {
    const comparison = compareBaseline({
      currentFiles: ['new.ts'],
      baselineEntries: [{ file: 'new.ts', reason }],
      baseFiles: [],
    });
    const text = [
      prettierFixMessage('new.ts'),
      ...formatBaselineErrors('prettier', comparison),
    ].join('\n');
    expect(text).toContain('Format new.ts with `pnpm exec prettier --write new.ts`.');
    expect(text).toContain('The prettier baseline added new.ts');
  });

  it('allows the initial baseline when the git base has none', () => {
    const comparison = compareBaseline({
      currentFiles: ['new.ts'],
      baselineEntries: [{ file: 'new.ts', reason }],
      baseFiles: null,
    });
    expect(formatBaselineErrors('prettier', comparison)).toEqual([]);
  });

  it('names the fix for a file ESLint cannot parse and does not grandfather it', () => {
    const fatal = {
      line: 1,
      ruleId: null,
      fatal: true,
      severity: 2,
      message: 'Parsing error: Unexpected token',
    };
    const ruleError = {
      severity: 2,
      ruleId: '@typescript-eslint/no-unused-vars',
      message: "'x' is defined but never used.",
    };
    expect(isFatalLintMessage(fatal)).toBe(true);
    expect(ruleLintErrors([fatal, ruleError])).toEqual([ruleError]);
    expect(eslintFixMessage('packages/dashboard/serve.mjs', fatal)).toBe(
      'Fix the syntax error in packages/dashboard/serve.mjs:1 so ESLint can parse the file: Parsing error: Unexpected token',
    );
  });

  it('does not fetch when origin/main already resolves', () => {
    const calls = [];
    const missing = new Error('missing');
    missing.stderr = "fatal: path 'quality/baseline.json' does not exist in 'origin/main'";
    const base = readBaseBaseline({
      originMainResolves() {
        calls.push('resolve');
        return true;
      },
      fetchMain() {
        calls.push('fetch');
      },
      refExists() {
        return true;
      },
      show() {
        throw missing;
      },
    });
    expect(calls).toEqual(['resolve']);
    expect(base).toBe(null);
  });

  it('fetches origin/main only when that ref cannot be resolved', () => {
    const calls = [];
    let resolved = false;
    const base = readBaseBaseline({
      originMainResolves() {
        return resolved;
      },
      fetchMain() {
        calls.push('fetch');
        resolved = true;
      },
      refExists() {
        return resolved;
      },
      show() {
        calls.push('show');
        return JSON.stringify({ eslint: [], prettier: [], typescriptUnused: [] });
      },
    });
    expect(calls).toEqual(['fetch', 'show']);
    expect(base.eslint).toEqual([]);
  });

  it('passes --depth only when the repository is already shallow', () => {
    expect(fetchMainArgs(false)).toEqual(['fetch', 'origin', 'main']);
    expect(fetchMainArgs(true)).toEqual(['fetch', '--depth=1', 'origin', 'main']);
  });

  it('ignores compiled output in any directory', () => {
    const ignores = eslintConfig.flatMap((block) => block.ignores ?? []);
    expect(ignores).toEqual(
      expect.arrayContaining([
        '**/dist/**',
        '**/node_modules/**',
        '**/out/**',
        '**/intermediate/**',
      ]),
    );
  });

  it('names the unused-local typecheck fix', () => {
    expect(
      typescriptUnusedFixMessage(
        'packages/core/src/diagnostics.ts',
        3,
        'unusedLocalForProof',
        'TS6133',
      ),
    ).toBe(
      "Remove the unused local or parameter 'unusedLocalForProof' in packages/core/src/diagnostics.ts:3, or prefix it with _ if the signature has to keep it.",
    );
  });
});
