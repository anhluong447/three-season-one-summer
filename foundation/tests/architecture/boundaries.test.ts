import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const FOUNDATION_DIR = path.resolve(import.meta.dirname, '..', '..');
const CHECK = path.join(FOUNDATION_DIR, 'tools', 'architecture', 'check.mjs');
const TSC = path.join(FOUNDATION_DIR, 'node_modules', 'typescript', 'bin', 'tsc');
const FIXTURES = path.join(FOUNDATION_DIR, 'tests', 'fixtures');

interface Report {
  summary: { ok: boolean; violations: number; suppressed: number; byRule: Record<string, number> };
  violations: { rule: string; file: string; message: string; name?: string }[];
  edgeCount: number;
}

interface Run {
  status: number;
  report: Report | null;
  stdout: string;
  stderr: string;
}

function runCheck(sourceRoot: string, extra: string[] = []): Run {
  const result = spawnSync(process.execPath, [CHECK, '--source-root', sourceRoot, '--json', ...extra], {
    cwd: FOUNDATION_DIR,
    encoding: 'utf8',
  });
  const stdout = result.stdout ?? '';
  let report: Report | null = null;
  try {
    report = JSON.parse(stdout) as Report;
  } catch {
    report = null;
  }
  return { status: result.status ?? -1, report, stdout, stderr: result.stderr ?? '' };
}

function runTsc(configPath: string): { status: number; output: string } {
  const result = spawnSync(process.execPath, [TSC, '-p', configPath], {
    cwd: FOUNDATION_DIR,
    encoding: 'utf8',
  });
  return { status: result.status ?? -1, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

const EXPECTED_RULES = [
  'LAYER_IMPORT',
  'TYPE_IMPORT',
  'DYNAMIC_IMPORT',
  'REEXPORT_ORIGIN',
  'UNRESOLVED_IMPORT',
  'ESCAPE_SOURCE_ROOT',
  'INNER_EXTERNAL_IMPORT',
  'RUNTIME_CYCLE',
  'FORBIDDEN_GLOBAL',
  'FORBIDDEN_CONSTRUCT',
];

describe('module boundary gate', () => {
  it('reports every violation class against the negative fixture and fails', () => {
    const run = runCheck(path.join(FIXTURES, 'negative', 'src'));
    expect(run.status, run.stdout).toBe(1);
    expect(run.report).not.toBeNull();
    const rules = Object.keys(run.report?.summary.byRule ?? {});
    for (const rule of EXPECTED_RULES) {
      expect(rules, `missing ${rule} in ${rules.join(', ')}`).toContain(rule);
    }
    expect(run.report?.summary.violations).toBeGreaterThan(0);
  });

  it('resolves aliased type-only imports, not just value imports', () => {
    const run = runCheck(path.join(FIXTURES, 'negative', 'src'));
    const hit = run.report?.violations.find((item) => item.rule === 'TYPE_IMPORT');
    expect(hit?.message).toContain('type-only');
    expect(hit?.file).toContain('application/deep/leak.ts');
  });

  it('resolves dynamic import() through the alias map', () => {
    const run = runCheck(path.join(FIXTURES, 'negative', 'src'));
    const hit = run.report?.violations.find((item) => item.rule === 'DYNAMIC_IMPORT');
    expect(hit?.message).toContain('@data/content/loader.ts');
  });

  it('follows a barrel re-export to the module that leaks', () => {
    const run = runCheck(path.join(FIXTURES, 'negative', 'src'));
    const hits = run.report?.violations.filter((item) => item.rule === 'REEXPORT_ORIGIN') ?? [];
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((item) => item.file.endsWith('application/ports/clock.ts'))).toBe(true);
    expect(hits[0]?.message).toContain('presentation module');
  });

  it('flags platform globals and constructor escapes by name', () => {
    const run = runCheck(path.join(FIXTURES, 'negative', 'src'));
    const names = new Set(
      (run.report?.violations ?? []).filter((item) => item.name !== undefined).map((item) => item.name),
    );
    for (const name of ['document', 'Math.random', 'setTimeout', 'window', 'window.TS', 'Function']) {
      expect(names, `missing ${name}`).toContain(name);
    }
  });

  it('rejects presentation imports of engine internals, the save store and legacy mutators', () => {
    const run = runCheck(path.join(FIXTURES, 'negative-native', 'src'));
    expect(run.status, run.stdout).toBe(1);
    expect(run.report).not.toBeNull();
    const byRule = run.report?.summary.byRule ?? {};
    expect(byRule.PRESENTATION_ENGINE_IMPORT).toBe(4);
    expect(byRule.PRESENTATION_SAVE_IMPORT).toBe(1);
    expect(byRule.PRESENTATION_LEGACY_IMPORT).toBe(1);
    expect(byRule.LAYER_IMPORT).toBe(1);

    const engineFiles = new Set(
      (run.report?.violations ?? [])
        .filter((item) => item.rule === 'PRESENTATION_ENGINE_IMPORT')
        .map((item) => item.file),
    );
    for (const kind of ['valueImport', 'typeImport', 'dynamicImport', 'reexport']) {
      expect(
        [...engineFiles].some((file) => file.includes(`presentation/native/${kind}.ts`)),
        `missing ${kind} in ${[...engineFiles].join(', ')}`,
      ).toBe(true);
    }
  });

  it('accepts the clean fixture without violations', () => {
    const run = runCheck(path.join(FIXTURES, 'clean', 'src'));
    expect(run.stderr).toBe('');
    expect(run.status, run.stdout).toBe(0);
    expect(run.report?.summary.violations).toBe(0);
    expect(run.report?.edgeCount).toBeGreaterThan(0);
  });

  it('suppresses exactly the allowlisted hit and keeps the rest', () => {
    const allowlist = path.join(FIXTURES, 'negative', 'tmp-allowlist.json');
    fs.writeFileSync(
      allowlist,
      `${JSON.stringify(
        {
          version: 1,
          entries: [
            {
              rule: 'REEXPORT_ORIGIN',
              path: 'foundation/tests/fixtures/negative/src/application/ports/clock.ts',
              reason: 'fixture: proves one entry suppresses one hit',
              removalTask: 'none, fixture only',
            },
          ],
        },
        null,
        2,
      )}\n`,
    );
    try {
      const run = runCheck(path.join(FIXTURES, 'negative', 'src'), ['--allowlist', allowlist]);
      expect(run.report?.summary.suppressed).toBe(1);
      expect(run.report?.summary.byRule.REEXPORT_ORIGIN).toBe(1);
      expect(run.status).toBe(1);
    } finally {
      fs.rmSync(allowlist, { force: true });
    }
  });

  it('reports an allowlist entry that matches nothing', () => {
    const allowlist = path.join(FIXTURES, 'negative', 'tmp-stale.json');
    fs.writeFileSync(
      allowlist,
      `${JSON.stringify(
        {
          version: 1,
          entries: [
            {
              rule: 'LAYER_IMPORT',
              path: 'foundation/src/removed/**',
              reason: 'fixture: stale entry',
              removalTask: 'fixture only',
            },
          ],
        },
        null,
        2,
      )}\n`,
    );
    try {
      const run = runCheck(path.join(FIXTURES, 'clean', 'src'), ['--allowlist', allowlist]);
      expect(run.status).toBe(1);
      expect(run.report?.summary.byRule.ALLOWLIST_STALE).toBe(1);
    } finally {
      fs.rmSync(allowlist, { force: true });
    }
  });

  it('ships an empty, valid allowlist for the real tree', () => {
    const allowlist = JSON.parse(
      fs.readFileSync(path.join(FOUNDATION_DIR, 'architecture-allowlist.json'), 'utf8'),
    ) as { version: number; entries: unknown[] };
    expect(allowlist.version).toBe(1);
    expect(allowlist.entries).toEqual([]);
  });

  it('keeps the inner-layer typecheck DOM-free and honest', () => {
    const config = JSON.parse(
      fs.readFileSync(path.join(FOUNDATION_DIR, 'tsconfig.inner.json'), 'utf8'),
    ) as { compilerOptions: { lib: string[]; types: string[] }; include: string[] };
    expect(config.compilerOptions.lib.some((lib) => lib.startsWith('DOM'))).toBe(false);
    expect(config.compilerOptions.types).toEqual([]);
    for (const pattern of config.include) {
      expect(pattern).toMatch(/src\/(domain|application|data)\//);
    }
  });

  it('compiles the real inner layers without DOM types', () => {
    const run = runTsc(path.join(FOUNDATION_DIR, 'tsconfig.inner.json'));
    expect(run.status, run.output).toBe(0);
  });

  it('fails the DOM-free typecheck when a domain file touches the DOM', () => {
    const run = runTsc(path.join(FIXTURES, 'negative-dom', 'tsconfig.json'));
    expect(run.status).not.toBe(0);
    expect(run.output).toContain("Cannot find name 'document'");
  });
});
