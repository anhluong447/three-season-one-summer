// tools/content/content_validation.test.js
// Focused coverage for the R00.03 content validation review fixes:
//   1. malformed `any`/`all` (non-array) must not crash the inventory walker,
//   2. scalar `effects` values are validated like the runtime accepts them,
//   3. dedup no longer masks a distinct invalid leaf in the same field,
//   4. only approved source changes pass, independent of the warning baseline.
//   5. absent or unreadable warning baselines fail closed on current warnings.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync, spawnSync } = require('child_process');

const L = require('./lib');
const Inv = require('./inventory');
const { Issues } = require('./checks-core');
const { runChecks } = require('./checks');
const { checkSourceIntegrity } = require('./source-integrity');
const { aggregateHash, sha256 } = require('../lib/project');

console.log("=== RUNNING CONTENT VALIDATION TEST SUITE (R00.03 review fixes) ===");

const ROOT_REF = 'data/review/checks.json#';
const SYNTHETIC = {
  malformedAny: { cond: { any: 'flag.review_bad_any' } },
  malformedAll: { cond: { all: 7 } },
  nestedNotAny: { cond: { not: { any: 42 } } },
  goodCondition: { cond: { all: ['flag.review_good_leaf'] } },
  scalarEffect: { effects: 'flag review_scalar_effect' },
  scalarBadEffect: { effects: 'rel mira charm 5' },
  scalarNonStringEffect: { effects: 42 },
  beliefMap: { effectsOnBelief: { mira: { trust: 4 } } },
  promiseEffectList: { effectsOnComplete: ['flag review_promise_effect'] },
  dupLeaves: { cond: ['bogus_one >= 1', 'bogus_two >= 2'] },
  dupEnum: { cond: ['slot == bogus_slot', 'weekday == funday'] },
};

const ctx = L.loadContent();
assert.strictEqual(ctx.loadError, null, 'content data layer must load in the audit vm');
ctx.raw['review/checks.json'] = SYNTHETIC;

// 1. The inventory reference walker used to call Conditions.leaves(), which
// throws `cond.any.forEach is not a function` on a scalar `any`. It must survive
// the malformed trees and still count the well-formed sibling leaf.
console.log("Test 1: malformed any/all conditions do not crash inventory, and are reported...");
const built = Inv.buildInventory(ctx);
const expressions = built.inventory.references.conditions.expressions;
assert.strictEqual(expressions['flag.review_good_leaf'], 1, 'well-formed leaf must still be inventoried');
assert.ok(!Object.prototype.hasOwnProperty.call(expressions, 'flag.review_bad_any'), 'a non-array `any` is not a readable leaf');

const { report } = runChecks(ctx, built);
const matching = (code, ref, needle) => report.issues.filter((issue) =>
  issue.code === code && (!ref || issue.ref === ref) && (!needle || issue.message.includes(needle)));

for (const field of ['malformedAny', 'malformedAll', 'nestedNotAny']) {
  const ref = `${ROOT_REF}.${field}.cond`;
  const shape = matching('condition.shape', ref, '"any" must be an array').concat(
    matching('condition.shape', ref, '"all" must be an array'));
  assert.strictEqual(shape.length, 1, `${field} must produce one shape diagnostic, got ${JSON.stringify(matching('condition.shape', ref).map((i) => i.message))}`);
}
console.log("  -> PASS: malformed any/all handled and diagnosed.");

// 2. Runtime Effects.run() accepts a scalar effect string (`[list]` wrap). The
// validator must validate scalars instead of silently skipping them.
console.log("Test 2: scalar effects are validated like the runtime...");
const scalarType = matching('effect.type', `${ROOT_REF}.scalarEffect.effects`);
const scalarInvalid = matching('effect.invalid', `${ROOT_REF}.scalarEffect.effects`);
assert.strictEqual(scalarType.length + scalarInvalid.length, 0, 'a valid scalar effect must not be reported as malformed');
assert.ok(report.references.flags.writtenInData.includes('review_scalar_effect'), 'scalar effect flag write must be recorded');
assert.strictEqual(matching('effect.rel-field', `${ROOT_REF}.scalarBadEffect.effects`).length, 1, 'a scalar effect with an invalid field must be validated');
assert.strictEqual(matching('effect.type', `${ROOT_REF}.scalarNonStringEffect.effects`).length, 1, 'a non-string scalar effect is an error');
const beliefRef = `${ROOT_REF}.beliefMap.effectsOnBelief`;
assert.strictEqual(report.issues.filter((issue) => issue.ref === beliefRef).length, 0, 'effectsOnBelief is a heroine->delta map, not an effect list');
assert.ok(report.references.flags.writtenInData.includes('review_promise_effect'), 'effectsOnComplete arrays are still validated');
console.log("  -> PASS: scalar effects validated.");

// 3. Two distinct findings under the same `cond` field previously shared the
// dedup key `condition.invalid|<ref>` and only the first was reported.
console.log("Test 3: distinct invalid leaves in one field are not masked...");
const dupRef = `${ROOT_REF}.dupLeaves.cond`;
const dupIssues = matching('condition.invalid', dupRef);
assert.strictEqual(dupIssues.length, 2, `expected both leaves to be reported, got ${JSON.stringify(dupIssues.map((i) => i.message))}`);
assert.ok(dupIssues.some((i) => i.message.includes('bogus_one')), 'first leaf reported');
assert.ok(dupIssues.some((i) => i.message.includes('bogus_two')), 'second leaf reported');
assert.ok(dupIssues.every((i) => i.key.startsWith(`condition.invalid|${dupRef}`)), 'dedup keys stay scoped to code+field');
assert.ok(dupIssues.some((i) => i.key === `condition.invalid|${dupRef}`), 'the first finding keeps the baseline key format');

const enumRef = `${ROOT_REF}.dupEnum.cond`;
const enumIssues = matching('condition.enum', enumRef);
assert.strictEqual(enumIssues.length, 2, `expected both enum errors to be reported, got ${JSON.stringify(enumIssues.map((i) => i.message))}`);
assert.ok(enumIssues.some((i) => i.message.includes('bogus_slot')), 'invalid slot reported');
assert.ok(enumIssues.some((i) => i.message.includes('funday')), 'invalid weekday reported');

const probe = new Issues();
probe.error('condition.invalid', 'content', 'bad one', 'probe#.cond');
probe.error('condition.invalid', 'content', 'bad two', 'probe#.cond');
probe.error('condition.invalid', 'content', 'bad one', 'probe#.cond');
assert.strictEqual(probe.list.length, 2, 'exact repeats still collapse to one issue');
assert.strictEqual(probe.list[0].key, 'condition.invalid|probe#.cond');
assert.strictEqual(probe.list[1].key, 'condition.invalid|probe#.cond|bad two');
console.log("  -> PASS: dedup keeps distinct messages and the historical key.");

console.log("Test 4: exact source changes require the original manifest and approved bytes...");
const manifest = L.sourceManifest();
const source = report.sourceIntegrity;
assert.deepStrictEqual(source.problems, [], 'the approved repair set must pass');

// The manifest was captured on Windows. The exact Git bytes for these two
// unchanged files must also work without modifying or regenerating the manifest.
const strings = ['data/strings/ui.json', 'data/strings/vi.json'];
const gitBytes = ctx.dataFiles.map((file) => strings.includes(file.path) ? {
  ...file,
  sha256: sha256(execFileSync('git', ['show', `${manifest.revision.head}:${file.path}`], { cwd: L.ROOT })),
} : file);
assert.deepStrictEqual(checkSourceIntegrity(gitBytes, manifest).problems, []);

const before = new Map(manifest.sourceTrees.data.files.map((file) => [file.path, file.sha256]));
const changed = 'data/dialogue/rival_mira.json';
const unchanged = 'data/activities.json';
const removed = 'data/ambient.json';
const extra = 'data/review.txt';
const drifted = ctx.dataFiles.filter((file) => file.path !== removed).map((file) => {
  if (file.path === changed) return { ...file, sha256: before.get(changed) };
  if (file.path === unchanged) return { ...file, sha256: before.get(removed) };
  return file;
}).concat({ path: extra, sha256: before.get(removed) });
assert.deepStrictEqual(checkSourceIntegrity(drifted, manifest).problems.map(({ ref }) => ref).sort(),
  [changed, unchanged, removed, extra].sort(), 'reject a reverted repair, edited original, missing file and extra file');

const replacedManifest = structuredClone(manifest);
const tree = replacedManifest.sourceTrees.data;
tree.files = tree.files.map((file) => file.path === changed ? ctx.dataFiles.find((f) => f.path === changed) : file);
for (const badManifest of [null, replacedManifest]) {
  assert.ok(checkSourceIntegrity(ctx.dataFiles, badManifest).problems.some(({ ref }) => ref === 'source-manifest.json'));
}
tree.hash = replacedManifest.content.hash = aggregateHash(tree.files);
assert.ok(checkSourceIntegrity(ctx.dataFiles, replacedManifest).problems.some(({ ref }) => ref === 'source-manifest.json'),
  'a self-consistent regenerated manifest is not the b449855 baseline');
console.log("  -> PASS: exact source changes and immutable baseline enforced.");

console.log("Test 5: staged and working-tree drift block validation and cannot be baselined...");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-content-'));
try {
  const warningBaseline = `${L.REPORT_DIR}/content-warnings.baseline.json`;
  const validationJson = path.join(scratch, L.REPORT_DIR, 'content-validation.json');
  for (const rel of ['data', 'js', 'tools/content', 'tools/lib/project.js', 'tools/modules.json',
    `${L.REPORT_DIR}/source-manifest.json`, warningBaseline]) {
    fs.cpSync(path.join(L.ROOT, rel), path.join(scratch, rel), { recursive: true });
  }
  const objects = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-path', 'objects'], {
    cwd: L.ROOT, encoding: 'utf8',
  }).trim();
  const env = { ...process.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects };
  const git = (...args) => execFileSync('git', args, { cwd: scratch, env, stdio: 'pipe' });
  const validate = (...args) => spawnSync(process.execPath, ['tools/content/validate.js', '--no-legacy', ...args], {
    cwd: scratch, env, encoding: 'utf8',
  });
  git('init', '--quiet');
  git('update-ref', '--no-deref', 'HEAD', manifest.revision.head);
  git('read-tree', 'HEAD');
  git('add', '--', changed);
  const accepted = validate('--strict');
  assert.strictEqual(accepted.status, 0, accepted.stdout + accepted.stderr);
  const acceptedReport = JSON.parse(fs.readFileSync(validationJson, 'utf8'));
  assert.ok(acceptedReport.baseline.resolved.includes('dialogue.speaker|rival_warn_mira.a'),
    'the repaired reference should resolve its recorded warning without rebaselining');
  assert.deepStrictEqual(fs.readFileSync(path.join(scratch, warningBaseline)), fs.readFileSync(path.join(L.ROOT, warningBaseline)));

  const changedFile = path.join(scratch, changed);
  const correctBytes = fs.readFileSync(changedFile);
  fs.appendFileSync(changedFile, '\n');
  git('add', '--', changed);
  fs.writeFileSync(changedFile, correctBytes);
  fs.writeFileSync(path.join(scratch, extra), 'unexpected non-JSON file');
  const warningPath = path.join(scratch, warningBaseline);
  const recorded = JSON.parse(fs.readFileSync(warningPath, 'utf8'));
  for (const path of [changed, extra]) recorded.entries.push({ key: `source.integrity|${path}`, severity: 'error' });
  const attemptsToWaive = JSON.stringify(recorded);
  fs.writeFileSync(warningPath, attemptsToWaive);
  const rejected = validate('--update-baseline');
  assert.strictEqual(rejected.status, 1, rejected.stdout + rejected.stderr);
  const rejectedReport = JSON.parse(fs.readFileSync(validationJson, 'utf8'));
  assert.ok(rejectedReport.sourceIntegrity.problems.some(({ ref, message }) => ref === changed && message.includes('Git index')));
  assert.ok(rejectedReport.sourceIntegrity.problems.some(({ ref }) => ref === extra));
  assert.strictEqual(fs.readFileSync(warningPath, 'utf8'), attemptsToWaive,
    'a failing integrity gate must not rewrite the warning baseline');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log("  -> PASS: staged and working-tree drift rejected independently of the warning baseline.");

console.log("Test 6: missing and unreadable warning baselines fail closed...");
const validateModule = require('./validate');
const unitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-baseline-state-'));
try {
  const probeWarning = { key: 'dialogue.speaker|probe.a', severity: 'warning', code: 'dialogue.speaker', family: 'dialogue', message: 'probe warning', ref: 'probe.a' };
  const probeInfo = { key: 'asset.placeholders|probe', severity: 'info', code: 'asset.placeholders', family: 'art', message: 'probe info', ref: 'probe' };

  const absent = validateModule.readBaseline(path.join(unitDir, 'missing.json'));
  assert.strictEqual(absent.state, 'absent');
  const absentComparison = validateModule.compareBaseline([probeWarning, probeInfo], absent);
  assert.deepStrictEqual(absentComparison.newIssues.map((issue) => issue.key), [probeWarning.key],
    'a missing baseline makes every current warning new');
  assert.strictEqual(validateModule.computeBlocking({ strict: false, sourceOk: true, baseline: absentComparison, hasErrors: false }), true,
    'a missing baseline must block on new warnings, not only errors');
  assert.strictEqual(validateModule.computeBlocking({ strict: false, sourceOk: true, baseline: validateModule.compareBaseline([probeInfo], absent), hasErrors: false }), false,
    'info-only diagnostics do not block an absent baseline');

  const corruptFile = path.join(unitDir, 'corrupt.json');
  fs.writeFileSync(corruptFile, '{ not json');
  const corrupt = validateModule.readBaseline(corruptFile);
  assert.strictEqual(corrupt.state, 'unreadable');
  assert.ok(corrupt.error && corrupt.error.includes('not valid JSON'), 'the unreadable baseline keeps its parse error');
  assert.strictEqual(validateModule.computeBlocking({ strict: false, sourceOk: true, baseline: validateModule.compareBaseline([], corrupt), hasErrors: false }), true,
    'an unreadable baseline blocks even when no current issue exists');

  const malformedFile = path.join(unitDir, 'malformed.json');
  fs.writeFileSync(malformedFile, JSON.stringify({ entries: [{ key: 'dialogue.speaker|probe.a' }] }));
  assert.strictEqual(validateModule.readBaseline(malformedFile).state, 'unreadable', 'entries without a known severity are unusable');
  fs.writeFileSync(malformedFile, JSON.stringify({ entries: {} }));
  assert.strictEqual(validateModule.readBaseline(malformedFile).state, 'unreadable', 'a non-array entries field is unusable');

  const okFile = path.join(unitDir, 'ok.json');
  fs.writeFileSync(okFile, JSON.stringify({ entries: [{ key: probeWarning.key, severity: 'warning' }] }));
  const ok = validateModule.readBaseline(okFile);
  assert.strictEqual(ok.state, 'ok');
  const knownComparison = validateModule.compareBaseline([probeWarning], ok);
  assert.strictEqual(validateModule.computeBlocking({ strict: false, sourceOk: true, baseline: knownComparison, hasErrors: false }), false,
    'a readable baseline keeps known warnings non-blocking');
  assert.strictEqual(validateModule.computeBlocking({ strict: true, sourceOk: true, baseline: knownComparison, hasErrors: true }), true,
    '--strict still fails on current errors');
  assert.strictEqual(validateModule.computeBlocking({ strict: false, sourceOk: false, baseline: knownComparison, hasErrors: false }), true,
    'source integrity failures always block');
  const escalatedComparison = validateModule.compareBaseline([{ ...probeWarning, severity: 'error' }], ok);
  assert.strictEqual(escalatedComparison.escalated.length, 1);
  assert.strictEqual(validateModule.computeBlocking({ strict: false, sourceOk: true, baseline: escalatedComparison, hasErrors: false }), true,
    'severity escalations block');
} finally {
  fs.rmSync(unitDir, { recursive: true, force: true });
}

// End-to-end in an isolated checkout: the CLI must fail closed for absent and
// corrupt baselines, and only an explicit --update-baseline may accept them.
const scratchBaseline = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-content-baseline-'));
try {
  const warningBaseline = `${L.REPORT_DIR}/content-warnings.baseline.json`;
  const validationJson = path.join(scratchBaseline, L.REPORT_DIR, 'content-validation.json');
  for (const rel of ['data', 'js', 'tools/content', 'tools/lib/project.js', 'tools/modules.json',
    `${L.REPORT_DIR}/source-manifest.json`]) {
    fs.cpSync(path.join(L.ROOT, rel), path.join(scratchBaseline, rel), { recursive: true });
  }
  const objects = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-path', 'objects'], {
    cwd: L.ROOT, encoding: 'utf8',
  }).trim();
  const env = { ...process.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects };
  const git = (...args) => execFileSync('git', args, { cwd: scratchBaseline, env, stdio: 'pipe' });
  const validate = (...args) => spawnSync(process.execPath, ['tools/content/validate.js', '--no-legacy', ...args], {
    cwd: scratchBaseline, env, encoding: 'utf8',
  });
  git('init', '--quiet');
  git('update-ref', '--no-deref', 'HEAD', manifest.revision.head);
  git('read-tree', 'HEAD');

  const baselinePath = path.join(scratchBaseline, warningBaseline);
  fs.writeFileSync(baselinePath, '{ not json');
  const corruptRun = validate();
  assert.strictEqual(corruptRun.status, 1, corruptRun.stdout + corruptRun.stderr);
  const corruptReport = JSON.parse(fs.readFileSync(validationJson, 'utf8'));
  assert.strictEqual(corruptReport.baseline.state, 'unreadable');
  assert.ok(corruptReport.baseline.error);
  assert.strictEqual(corruptReport.blocking, true);
  assert.strictEqual(fs.readFileSync(baselinePath, 'utf8'), '{ not json', 'a failing run must not rewrite an unreadable baseline');

  const repaired = validate('--update-baseline');
  assert.strictEqual(repaired.status, 0, repaired.stdout + repaired.stderr);
  assert.strictEqual(JSON.parse(fs.readFileSync(validationJson, 'utf8')).baseline.state, 'ok',
    '--update-baseline explicitly replaces an unreadable baseline');

  fs.rmSync(baselinePath);
  const absentRun = validate();
  const absentReport = JSON.parse(fs.readFileSync(validationJson, 'utf8'));
  assert.strictEqual(absentReport.baseline.state, 'absent');
  const nonInfo = (absentReport.summary.bySeverity.warning || 0) + (absentReport.summary.bySeverity.error || 0);
  assert.strictEqual(absentReport.blocking, nonInfo > 0, 'an absent baseline must block on current warnings/errors');
  assert.strictEqual(absentRun.status, nonInfo > 0 ? 1 : 0, absentRun.stdout + absentRun.stderr);
  assert.ok(!fs.existsSync(baselinePath), 'a failing default run must not create the baseline');

  const bootstrapped = validate('--update-baseline');
  assert.strictEqual(bootstrapped.status, 0, bootstrapped.stdout + bootstrapped.stderr);
  assert.ok(fs.existsSync(baselinePath), '--update-baseline bootstraps an absent baseline');
  assert.strictEqual(JSON.parse(fs.readFileSync(validationJson, 'utf8')).baseline.state, 'ok');
} finally {
  fs.rmSync(scratchBaseline, { recursive: true, force: true });
}
console.log("  -> PASS: missing/unreadable baselines fail closed; explicit updates still bootstrap.");

console.log("=== CONTENT VALIDATION TEST SUITE PASSED ===");
