#!/usr/bin/env node
/* ============================================================================
 * phase-a1.ts — A.1.08.02 verification command contract.
 *
 *   node tools/verify/phase-a1.ts core       -> npm run verify:core
 *   node tools/verify/phase-a1.ts phase-a1   -> npm run verify:phase-a1
 *   node tools/verify/phase-a1.ts --list     -> print the plan, run nothing
 *
 * One deterministic aggregate: fixed step order, recorded command, exit code,
 * elapsed time, git commit/tree, worktree state, environment, evidence paths
 * with sha256, and a status/reason per step. Independent steps keep running
 * after a failure; only dependents are BLOCKED. The process exits non-zero if
 * a step fails, if a step's declared evidence is missing or older than the
 * step, or if a mandatory numeric target (coverage) is below target.
 *
 * Aesthetic approval is never produced here. The asset review state is read
 * from reports/phase-a1/assets/qualification.json and reported as-is.
 * ========================================================================== */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FOUNDATION = path.resolve(HERE, '..', '..');
const REPO = path.resolve(FOUNDATION, '..');
const OUT_DIR = path.join(REPO, 'reports', 'phase-a1', 'verification');
const COVERAGE_SUMMARY = path.join(REPO, 'reports', 'phase-a1', 'parity', 'coverage-summary.json');
const QUALIFICATION = path.join(REPO, 'reports', 'phase-a1', 'assets', 'qualification.json');
const ASSET_MANIFEST = path.join(REPO, 'art', 'manifests', 'assets.json');
const CLEAN_CHECKOUT = path.join(OUT_DIR, 'clean-checkout.json');

type Status = 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_RUN' | 'PARTIAL';

interface StepSpec {
  readonly id: string;
  readonly gates: readonly string[];
  readonly evidence: readonly string[];
  readonly requires: readonly string[];
  readonly note: string;
}

interface EvidenceRecord {
  readonly path: string;
  readonly exists: boolean;
  readonly bytes: number | null;
  readonly sha256: string | null;
  readonly modifiedAt: string | null;
  readonly fresh: boolean;
}

interface StepRecord {
  readonly id: string;
  readonly gates: readonly string[];
  readonly note: string;
  readonly command: string;
  readonly status: Status;
  readonly exitCode: number | null;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly elapsedMs: number;
  readonly evidence: readonly EvidenceRecord[];
  readonly reason: string | null;
}

interface GateRecord {
  readonly id: string;
  readonly name: string;
  readonly status: Status;
  readonly evidence: readonly string[];
  readonly reason: string;
}

interface CoverageCheck {
  readonly path: string;
  readonly measured: boolean;
  readonly totals: Record<string, number> | null;
  readonly targets: { readonly statements: number; readonly branches: number };
  readonly status: Status;
  readonly reason: string;
}

interface AssetCheck {
  readonly measured: boolean;
  readonly total: number;
  readonly manifestTotal: number;
  readonly classifications: Record<string, number>;
  readonly aestheticApproval: string;
  readonly status: Status;
  readonly reason: string;
}

interface CleanCheckoutCheck {
  readonly path: string;
  readonly present: boolean;
  readonly testedCommit: string | null;
  readonly headCommit: string;
  readonly status: Status;
  readonly reason: string;
}

const GATE_DEFS: readonly { readonly id: string; readonly name: string }[] = [
  { id: 'A1-0', name: 'Baseline, content and scope' },
  { id: 'A1-1', name: 'Command/query contract and validation' },
  { id: 'A1-2', name: 'Native runtime, single writer, isolated fallback' },
  { id: 'A1-3', name: 'Playability (features, maps, minigames, locale, ending)' },
  { id: 'A1-4', name: 'Save safety, migration and deletion' },
  { id: 'A1-5', name: 'Parity, route qualification and coverage' },
  { id: 'A1-6', name: 'Browser E2E, lifecycle and network isolation' },
  { id: 'A1-7', name: 'Asset qualification and 11-map gap plan' },
  { id: 'A1-8', name: 'Clean checkout reproduction and strict aggregate' },
];

const CORE_STEPS: readonly StepSpec[] = [
  { id: 'typecheck', gates: ['A1-1'], evidence: [], requires: [], note: 'inner, web and tools TypeScript projects' },
  { id: 'lint', gates: ['A1-1'], evidence: [], requires: [], note: 'AST hygiene gate' },
  { id: 'arch:check', gates: ['A1-2'], evidence: [], requires: [], note: 'module boundary matrix and allowlist' },
  { id: 'test', gates: ['A1-1', 'A1-3'], evidence: [], requires: [], note: 'architecture negative fixtures and unit suites' },
  { id: 'test:parity', gates: ['A1-5'], evidence: [], requires: [], note: 'native vs V2 oracle differential' },
  { id: 'test:legacy', gates: ['A1-0', 'A1-1'], evidence: [], requires: [], note: 'R00 node:test suite plus save compatibility' },
  { id: 'content:validate', gates: ['A1-0'], evidence: [], requires: [], note: '69 authored records against pinned baseline' },
  { id: 'test:save:browser', gates: ['A1-4'], evidence: [], requires: [], note: 'real browser SaveStore deletion, needs Chrome/Edge' },
  { id: 'test:assets', gates: ['A1-7'], evidence: [], requires: [], note: 'offline asset pipeline suite' },
  { id: 'verify:assets', gates: ['A1-7'], evidence: ['reports/phase-a1/assets/qualification.json'], requires: [], note: 'assets:verify plus preview and qualification evidence' },
  { id: 'build', gates: ['A1-2'], evidence: ['foundation/dist/index.html'], requires: [], note: 'production build served by the browser suites' },
];

const PHASE_A1_STEPS: readonly StepSpec[] = [
  ...CORE_STEPS,
  { id: 'test:coverage', gates: ['A1-5'], evidence: ['reports/phase-a1/parity/coverage-summary.json'], requires: [], note: 'v8 coverage over src/domain and src/application' },
  { id: 'test:e2e:legacy', gates: ['A1-6'], evidence: ['reports/phase-a1/browser/legacy-e2e.json'], requires: ['build'], note: 'compatibility shell in a real browser' },
  { id: 'test:e2e:native', gates: ['A1-3', 'A1-6'], evidence: ['reports/phase-a1/browser/native-e2e.json'], requires: ['build'], note: 'served production native build, real input' },
  { id: 'test:lifecycle', gates: ['A1-6'], evidence: ['reports/phase-a1/browser/lifecycle.json'], requires: ['build'], note: 'start/return cycles, map changes, teardown' },
];

function sha256File(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function git(args: readonly string[]): string {
  const result = spawnSync('git', args, { cwd: REPO, encoding: 'utf8' });
  if (result.status !== 0) return '';
  return (result.stdout ?? '').trim();
}

function collectEvidence(relative: string, startedMs: number): EvidenceRecord {
  const absolute = path.join(REPO, relative);
  if (!fs.existsSync(absolute)) {
    return { path: relative, exists: false, bytes: null, sha256: null, modifiedAt: null, fresh: false };
  }
  const stat = fs.statSync(absolute);
  return {
    path: relative,
    exists: true,
    bytes: stat.size,
    sha256: sha256File(absolute),
    modifiedAt: stat.mtime.toISOString(),
    fresh: stat.mtimeMs >= startedMs - 2000,
  };
}

function readJson(file: string): Record<string, unknown> | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function runStep(spec: StepSpec, prior: Map<string, StepRecord>): StepRecord {
  const startedAt = new Date();
  const startedMs = startedAt.getTime();
  const blockedBy = spec.requires.filter((id) => prior.get(id)?.status !== 'PASS');
  if (blockedBy.length > 0) {
    return {
      id: spec.id,
      gates: spec.gates,
      note: spec.note,
      command: `npm run ${spec.id}`,
      status: 'BLOCKED',
      exitCode: null,
      startedAt: startedAt.toISOString(),
      finishedAt: startedAt.toISOString(),
      elapsedMs: 0,
      evidence: [],
      reason: `depends on ${blockedBy.join(', ')} which did not pass`,
    };
  }
  console.log(`\n=== ${spec.id} :: npm run ${spec.id} ===`);
  const result = spawnSync('npm', ['run', spec.id], {
    cwd: FOUNDATION,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
  });
  const finishedAt = new Date();
  const evidence = spec.evidence.map((relative) => collectEvidence(relative, startedMs));
  const stale = evidence.filter((entry) => !entry.exists || !entry.fresh);
  let status: Status = result.status === 0 ? 'PASS' : 'FAIL';
  let reason: string | null = null;
  if (result.error !== undefined) {
    status = 'BLOCKED';
    reason = `spawn failed: ${result.error.message}`;
  } else if (result.status === null) {
    status = 'FAIL';
    reason = `terminated by signal ${String(result.signal)}`;
  } else if (status === 'PASS' && stale.length > 0) {
    status = 'FAIL';
    reason = `exit 0 but evidence missing or stale: ${stale.map((entry) => entry.path).join(', ')}`;
  } else if (status === 'FAIL') {
    reason = `exit ${String(result.status)}`;
  }
  return {
    id: spec.id,
    gates: spec.gates,
    note: spec.note,
    command: `npm run ${spec.id}`,
    status,
    exitCode: result.status,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    elapsedMs: finishedAt.getTime() - startedMs,
    evidence,
    reason,
  };
}

function evaluateCoverage(profile: string): CoverageCheck {
  const targets = { statements: 90, branches: 85 } as const;
  if (profile !== 'phase-a1') {
    return { path: path.relative(REPO, COVERAGE_SUMMARY), measured: false, totals: null, targets, status: 'NOT_RUN', reason: 'coverage is part of the phase-a1 profile only' };
  }
  const raw = readJson(COVERAGE_SUMMARY);
  const totals = raw?.totals;
  if (raw === null || typeof totals !== 'object' || totals === null) {
    return { path: path.relative(REPO, COVERAGE_SUMMARY), measured: false, totals: null, targets, status: 'FAIL', reason: 'coverage-summary.json missing or unreadable' };
  }
  const values: Record<string, number> = {};
  for (const key of ['statements', 'branches', 'functions', 'lines']) {
    const value = (totals as Record<string, unknown>)[key];
    values[key] = typeof value === 'number' ? value : 0;
  }
  const statements = values.statements ?? 0;
  const branches = values.branches ?? 0;
  const below = statements < targets.statements || branches < targets.branches;
  return {
    path: path.relative(REPO, COVERAGE_SUMMARY),
    measured: true,
    totals: values,
    targets,
    status: below ? 'PARTIAL' : 'PASS',
    reason: below
      ? `statements ${statements}% (target ${targets.statements}%), branches ${branches}% (target ${targets.branches}%)`
      : `statements ${statements}% >= ${targets.statements}%, branches ${branches}% >= ${targets.branches}%`,
  };
}

function evaluateAssets(): AssetCheck {
  const qualification = readJson(QUALIFICATION);
  const manifest = readJson(ASSET_MANIFEST);
  const qualificationAssets = Array.isArray(qualification?.assets) ? (qualification?.assets as unknown[]) : [];
  const manifestAssets = Array.isArray(manifest?.assets) ? (manifest?.assets as unknown[]) : [];
  const classifications: Record<string, number> = {};
  let aestheticApproval = 'NEEDS_REVIEW';
  let classified = 0;
  for (const entry of qualificationAssets) {
    if (typeof entry !== 'object' || entry === null) continue;
    const record = entry as Record<string, unknown>;
    const classification = record.classification;
    if (typeof classification === 'string') {
      classifications[classification] = (classifications[classification] ?? 0) + 1;
      classified += 1;
    }
    if (typeof record.aestheticApproval === 'string') aestheticApproval = record.aestheticApproval;
  }
  const complete = qualification !== null && qualificationAssets.length === manifestAssets.length && classified === qualificationAssets.length;
  return {
    measured: qualification !== null,
    total: qualificationAssets.length,
    manifestTotal: manifestAssets.length,
    classifications,
    aestheticApproval,
    status: complete ? 'PASS' : 'FAIL',
    reason: complete
      ? `${String(qualificationAssets.length)} assets classified against ${String(manifestAssets.length)} manifest entries; aestheticApproval ${aestheticApproval} is not a mechanical PASS`
      : 'qualification.json is missing, unreadable or out of sync with art/manifests/assets.json',
  };
}

function evaluateCleanCheckout(headCommit: string): CleanCheckoutCheck {
  const raw = readJson(CLEAN_CHECKOUT);
  const relative = path.relative(REPO, CLEAN_CHECKOUT);
  if (raw === null) {
    return { path: relative, present: false, testedCommit: null, headCommit, status: 'NOT_RUN', reason: 'no clean-checkout evidence recorded; run the A.1.08.01 procedure' };
  }
  const testedCommit = typeof raw.commit === 'string' ? raw.commit : null;
  const result = typeof raw.result === 'object' && raw.result !== null ? (raw.result as Record<string, unknown>) : null;
  const outcome = typeof result?.status === 'string' ? result.status : 'FAIL';
  const relation = testedCommit === headCommit ? 'matches HEAD' : `tested ${testedCommit ?? 'unknown'}, HEAD ${headCommit}`;
  return {
    path: relative,
    present: true,
    testedCommit,
    headCommit,
    status: outcome === 'PASS' ? 'PASS' : 'FAIL',
    reason: `clean checkout ${outcome}; ${relation}`,
  };
}

function computeGates(steps: readonly StepRecord[], coverage: CoverageCheck, assets: AssetCheck, clean: CleanCheckoutCheck): GateRecord[] {
  return GATE_DEFS.map((definition) => {
    if (definition.id === 'A1-8') {
      return { id: definition.id, name: definition.name, status: clean.status, evidence: [clean.path], reason: clean.reason };
    }
    const related = steps.filter((step) => step.gates.includes(definition.id));
    const evidence = related.flatMap((step) => step.evidence.filter((entry) => entry.exists).map((entry) => entry.path));
    if (related.length === 0) {
      return { id: definition.id, name: definition.name, status: 'NOT_RUN', evidence, reason: 'no executed step maps to this gate in the current profile' };
    }
    const failed = related.filter((step) => step.status === 'FAIL');
    const blocked = related.filter((step) => step.status === 'BLOCKED');
    const nonPass = related.filter((step) => step.status !== 'PASS');
    let status: Status = 'PASS';
    let reason = `${String(related.length)} step(s) passed: ${related.map((step) => step.id).join(', ')}`;
    if (failed.length > 0) {
      status = 'FAIL';
      reason = `failed: ${failed.map((step) => `${step.id} (${step.reason ?? 'no reason'})`).join('; ')}`;
    } else if (blocked.length > 0) {
      status = 'BLOCKED';
      reason = `blocked: ${blocked.map((step) => step.id).join(', ')}`;
    } else if (nonPass.length > 0) {
      status = 'PARTIAL';
      reason = `not executed: ${nonPass.map((step) => step.id).join(', ')}`;
    }
    if (definition.id === 'A1-5' && status === 'PASS' && coverage.measured) {
      status = coverage.status;
      reason = `${reason}; coverage ${coverage.measured ? coverage.reason : 'not measured'}`;
    }
    if (definition.id === 'A1-5' && status !== 'PASS' && coverage.measured) {
      reason = `${reason}; coverage ${coverage.reason}`;
    }
    if (definition.id === 'A1-7' && status === 'PASS') {
      status = assets.status;
      reason = `${reason}; ${assets.reason}`;
    }
    return { id: definition.id, name: definition.name, status, evidence, reason };
  });
}

function markdown(report: Record<string, unknown>): string {
  const repository = report.repository as Record<string, unknown>;
  const environment = report.environment as Record<string, unknown>;
  const coverage = report.coverage as CoverageCheck;
  const assets = report.assets as AssetCheck;
  const steps = report.steps as StepRecord[];
  const gates = report.gates as GateRecord[];
  const result = report.result as Record<string, unknown>;
  const lines: string[] = [];
  const row = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;
  lines.push(`# ${String(report.kind)} — ${String(report.profile)}`);
  lines.push('');
  lines.push(`Generated ${String(report.generatedAt)} by \`${String(report.command)}\`.`);
  lines.push(`Branch \`${String(repository.branch)}\`, commit \`${String(repository.commit)}\`, tree \`${String(repository.tree)}\`, worktree ${repository.clean === true ? 'clean' : `dirty (${String((repository.dirty as unknown[]).length)} path(s) recorded)`}.`);
  lines.push('');
  lines.push('## Environment');
  lines.push('');
  lines.push(row(['field', 'value']));
  lines.push(row(['---', '---']));
  for (const key of ['platform', 'osRelease', 'architecture', 'node', 'npm', 'cpus', 'memoryBytes', 'browserExecutable']) {
    lines.push(row([key, String(environment[key] ?? 'unknown')]));
  }
  lines.push('');
  lines.push('## Steps');
  lines.push('');
  lines.push(row(['step', 'status', 'exit', 'elapsed', 'evidence', 'reason']));
  lines.push(row(['---', '---', '---', '---', '---', '---']));
  for (const step of steps) {
    const evidence = step.evidence.map((entry) => entry.path).join('<br>') || '—';
    lines.push(row([step.id, step.status, step.exitCode ?? '—', `${step.elapsedMs} ms`, evidence, step.reason ?? '—']));
  }
  lines.push('');
  lines.push('## Gates');
  lines.push('');
  lines.push(row(['gate', 'name', 'status', 'reason']));
  lines.push(row(['---', '---', '---', '---']));
  for (const gate of gates) lines.push(row([gate.id, gate.name, gate.status, gate.reason]));
  lines.push('');
  lines.push('## Coverage');
  lines.push('');
  if (coverage.totals === null) {
    lines.push(`Not measured in this profile (${coverage.reason}).`);
  } else {
    lines.push(row(['metric', 'measured', 'target']));
    lines.push(row(['---', '---', '---']));
    for (const key of ['statements', 'branches', 'functions', 'lines']) {
      const target = key === 'statements' || key === 'branches' ? `${String(coverage.targets[key])}%` : 'n/a';
      lines.push(row([key, `${String(coverage.totals[key] ?? 0)}%`, target]));
    }
    lines.push('');
    lines.push(`Status **${coverage.status}** — ${coverage.reason}. Source: \`${coverage.path}\`.`);
  }
  lines.push('');
  lines.push('## Asset review state');
  lines.push('');
  lines.push(`${assets.reason}. Classifications: ${Object.entries(assets.classifications).map(([key, value]) => `${key}=${String(value)}`).join(', ') || 'none'}.`);
  lines.push('');
  lines.push('## Result');
  lines.push('');
  lines.push(`**${String(result.status)}** (exit ${String(result.exitCode)}). ${String(result.reason)}`);
  lines.push('');
  return lines.join('\n');
}

function main(): void {
  const args = process.argv.slice(2);
  const profileArg = args.find((arg) => !arg.startsWith('--')) ?? 'phase-a1';
  const profile = profileArg === 'core' ? 'core' : 'phase-a1';
  const plan = profile === 'core' ? CORE_STEPS : PHASE_A1_STEPS;
  if (args.includes('--list')) {
    for (const step of plan) console.log(`${step.id}  gates=${step.gates.join(',')}  requires=${step.requires.join(',') || '—'}`);
    return;
  }

  const commit = git(['rev-parse', 'HEAD']);
  const tree = git(['rev-parse', 'HEAD^{tree}']);
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const dirty = git(['status', '--porcelain']).split('\n').filter((line) => line.length > 0);
  const startedAt = new Date();
  const steps: StepRecord[] = [];
  const prior = new Map<string, StepRecord>();
  for (const spec of plan) {
    const record = runStep(spec, prior);
    steps.push(record);
    prior.set(record.id, record);
    console.log(`--- ${record.id}: ${record.status}${record.reason === null ? '' : ` (${record.reason})`}`);
  }

  const coverage = evaluateCoverage(profile);
  const assets = evaluateAssets();
  const clean = evaluateCleanCheckout(commit);
  const gates = computeGates(steps, coverage, assets, clean);
  const failed = steps.filter((step) => step.status === 'FAIL');
  const blocked = steps.filter((step) => step.status === 'BLOCKED');
  const coverageBelowTarget = coverage.measured && coverage.status === 'PARTIAL';
  const exitCode = failed.length > 0 || blocked.length > 0 || coverageBelowTarget || assets.status === 'FAIL' || clean.status === 'FAIL' ? 1 : 0;
  const resultStatus: Status = exitCode === 0 ? 'PASS' : 'FAIL';
  const reasons: string[] = [];
  if (failed.length > 0) reasons.push(`failed steps: ${failed.map((step) => step.id).join(', ')}`);
  if (blocked.length > 0) reasons.push(`blocked steps: ${blocked.map((step) => step.id).join(', ')}`);
  if (coverageBelowTarget) reasons.push(`coverage below target: ${coverage.reason}`);
  if (assets.status === 'FAIL') reasons.push(`asset qualification: ${assets.reason}`);
  if (clean.status === 'FAIL') reasons.push(`clean checkout: ${clean.reason}`);
  if (reasons.length === 0) reasons.push('every mandatory step passed with fresh evidence');

  const report = {
    schemaVersion: 1,
    kind: 'verification-aggregate',
    profile,
    command: `npm run verify:${profile === 'core' ? 'core' : 'phase-a1'}`,
    generatedAt: new Date().toISOString(),
    startedAt: startedAt.toISOString(),
    elapsedMs: Date.now() - startedAt.getTime(),
    repository: { root: REPO, branch, commit, tree, clean: dirty.length === 0, dirty },
    environment: {
      platform: process.platform,
      osRelease: os.release(),
      architecture: process.arch,
      node: process.version,
      npm: spawnSync('npm', ['--version'], { encoding: 'utf8', shell: process.platform === 'win32' }).stdout?.trim() ?? null,
      cpus: os.cpus().length,
      memoryBytes: os.totalmem(),
      browserExecutable: process.env.TS_BROWSER_EXE ?? null,
    },
    steps,
    gates,
    coverage,
    assets,
    cleanCheckout: clean,
    result: { status: resultStatus, exitCode, reason: reasons.join('; ') },
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const base = path.join(OUT_DIR, profile === 'core' ? 'core' : 'phase-a1');
  fs.writeFileSync(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(`${base}.md`, markdown(report as unknown as Record<string, unknown>), 'utf8');

  console.log('\n=== verifications ===');
  for (const gate of gates) console.log(`${gate.status.padEnd(9)} ${gate.id}  ${gate.name}`);
  console.log(`\n${resultStatus}: ${reasons.join('; ')}`);
  console.log(`evidence: ${path.relative(REPO, `${base}.json`)} | ${path.relative(REPO, `${base}.md`)}`);
  if (exitCode !== 0) process.exitCode = 1;
}

main();
