Before opening a PR, run `pnpm run verify` and paste the command, the last 20 lines of output and the exit code under a `## Verify` heading in the PR body. Fix the cause of any failure; never skip, weaken or delete a check to get green.

`pnpm run verify` lints, checks formatting, typechecks the project and the test files, prints knip in report-only mode, builds, and runs tests. `quality/baseline.json` grandfathers existing violations per file, with a reason. That list only shrinks: fix the file and delete the entry. Do not add entries.
When a review or a person corrects you, add a check (lint rule, test or type) in the same PR when a tool can decide it, and write prose only when no tool can.
