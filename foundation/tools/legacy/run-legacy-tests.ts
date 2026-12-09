/* ============================================================================
 * run-legacy-tests.ts — the R00 legacy suite, run from the foundation package.
 *
 * The R00 oracle lives at the repository root (tests/legacy/). This runner
 * discovers the committed test files and executes them with node's own test
 * runner, then runs the standalone save-compatibility script, so `npm run
 * test:legacy` is a real command and not a mirror of someone else's script.
 *
 * Deliberately excluded (they mutate tracked files, see reports/phase-a/status.md):
 *   tests/run_all.js       rewrites docs/BALANCE.md
 *   tools/build.js         overwrites the untracked HTML artifacts
 *   tests/legacy/generate-fixtures.cjs   writes fixtures unless --check
 * ========================================================================== */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const FOUNDATION_DIR = path.resolve(import.meta.dirname, '..', '..');
const REPO_ROOT = path.resolve(FOUNDATION_DIR, '..');
const LEGACY_TESTS = path.join(REPO_ROOT, 'tests', 'legacy');
const STANDALONE = path.join(LEGACY_TESTS, 'save.test.cjs');
const EXCLUDED = new Set(['generate-fixtures.cjs', 'harness.cjs', 'oracle.cjs', 'server.js', 'cdp.js', 'draw-path.js', 'provenance.js', 'run.js']);

function discover(dir: string): string[] {
  const found: string[] = [];
  const visit = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        visit(full);
        continue;
      }
      if (!entry.name.endsWith('.test.cjs')) continue;
      if (EXCLUDED.has(entry.name)) continue;
      found.push(full);
    }
  };
  if (fs.existsSync(dir)) visit(dir);
  return found.sort();
}

function run(label: string, command: string, args: string[]): number {
  const result = spawnSync(command, args, { cwd: REPO_ROOT, stdio: 'inherit' });
  if (result.status !== 0) process.stderr.write(`${label}: exit ${result.status ?? 'null'}\n`);
  return result.status ?? 1;
}

const nodeTests = discover(LEGACY_TESTS);
if (nodeTests.length === 0) {
  process.stderr.write(`test:legacy: no *.test.cjs files under ${path.relative(REPO_ROOT, LEGACY_TESTS)}\n`);
  process.exit(2);
}

process.stdout.write(`test:legacy: ${nodeTests.length} node:test files + save compatibility script\n`);
let status = run('node --test', process.execPath, ['--test', ...nodeTests]);
if (status === 0 && fs.existsSync(STANDALONE)) {
  status = run('save.test.cjs', process.execPath, [STANDALONE]);
}
process.exit(status);
