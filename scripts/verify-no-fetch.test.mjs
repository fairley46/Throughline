import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './baseline.mjs';

const skip = process.env.THROUGHLINE_VERIFY_NO_FETCH_ASSERT === '1';

describe.skipIf(skip)('verify in a full clone', () => {
  it('does not fetch and does not become shallow when origin/main already resolves', () => {
    const root = repoRoot();
    const parent = mkdtempSync(join(tmpdir(), 'throughline-nofetch-'));
    const source = join(parent, 'source');
    const clone = join(parent, 'clone');
    const bin = join(parent, 'bin');
    mkdirSync(bin);
    const fetchLog = join(parent, 'fetch.log');
    const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    try {
      cpSync(root, source, {
        recursive: true,
        filter: (src) => {
          const rel = relative(root, src);
          if (rel === '') return true;
          const parts = rel.split(sep);
          if (['node_modules', '.git', 'out', 'intermediate'].includes(parts[0])) return false;
          if (parts.includes('dist')) return false;
          return true;
        },
      });
      const git = (args, cwd) =>
        execFileSync(realGit, args, {
          cwd,
          encoding: 'utf8',
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: 'Verify',
            GIT_AUTHOR_EMAIL: 'verify@throughline.local',
            GIT_COMMITTER_NAME: 'Verify',
            GIT_COMMITTER_EMAIL: 'verify@throughline.local',
          },
        });
      git(['init', '-b', 'main'], source);
      git(['add', '-A'], source);
      git(['commit', '-m', 'snapshot'], source);
      git(['clone', source, clone], parent);
      symlinkSync(join(root, 'node_modules'), join(clone, 'node_modules'), 'dir');

      const before = git(['rev-parse', '--is-shallow-repository'], clone).trim();
      git(['rev-parse', '--verify', '--quiet', 'origin/main'], clone);
      expect(before).toBe('false');

      writeFileSync(
        join(bin, 'git'),
        `#!/bin/sh\nif [ "$1" = "fetch" ]; then\n  echo "$*" >> ${JSON.stringify(fetchLog)}\n  echo "Do not fetch when origin/main already resolves. Pass --depth only if git rev-parse --is-shallow-repository prints true." >&2\n  exit 99\nfi\nexec ${JSON.stringify(realGit)} "$@"\n`,
      );
      execFileSync('chmod', ['755', join(bin, 'git')]);

      let output = '';
      let status = 0;
      try {
        output = execFileSync('pnpm', ['run', 'verify'], {
          cwd: clone,
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${bin}${sep === '/' ? ':' : ';'}${process.env.PATH}`,
            THROUGHLINE_VERIFY_NO_FETCH_ASSERT: '1',
          },
        });
      } catch (error) {
        status = typeof error.status === 'number' ? error.status : 1;
        output = `${error.stdout || ''}\n${error.stderr || ''}`;
      }
      const after = git(['rev-parse', '--is-shallow-repository'], clone).trim();
      if (status !== 0 || after !== 'false') {
        throw new Error(
          `Verify in a full clone that already has origin/main must not fetch and must stay non-shallow. Fetch would truncate history. exit ${status}, shallow ${after}\n${output.slice(-2500)}`,
        );
      }
      expect(after).toBe('false');
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  }, 180_000);
});
