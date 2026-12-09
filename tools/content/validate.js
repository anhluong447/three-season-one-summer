/* tools/content/validate.js  —  R00.03 content validation entrypoint and report
 *
 * Run: node tools/content/validate.js
 *      node tools/content/validate.js --update-baseline
 *      node tools/content/validate.js --strict
 *      node tools/content/validate.js --no-legacy
 *
 * Baseline policy is fail-closed: a missing baseline is a bootstrap state, and
 * an unreadable or malformed baseline is a hard failure. Both treat every
 * current warning/error as new, so neither can report success while warnings
 * exist. Only an explicit --update-baseline (source integrity must pass first)
 * records the current set as known.
 *
 * Do not run `node tools/migration/source-manifest.js` (or `npm run
 * r00:manifest`) as part of content validation: it overwrites
 * reports/phase-a/r00/source-manifest.json, the immutable provenance baseline
 * pinned by source-integrity.js. Use it only when intentionally re-pinning.
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const L = require('./lib');
const Inv = require('./inventory');
const { runChecks, summarize } = require('./checks');

const BASELINE_REL = `${L.REPORT_DIR}/content-warnings.baseline.json`;
const SEVERITY_RANK = { info: 0, warning: 1, error: 2 };
const BASELINE_POLICY = 'The warnings baseline records known R00.03 content defects/warnings. Source integrity failures are always blocking. ' +
  'A missing baseline is a bootstrap state and an unreadable one is a hard failure: both fail closed on every current warning/error, and an unreadable baseline blocks until it is repaired or explicitly replaced. ' +
  'With a readable baseline, default validation blocks new warnings/errors or severity escalations; --strict fails on any error, baselined or not.';

function runLegacyValidator() {
  const script = `
    const { validateData } = require('./tests/validator.js');
    const r = validateData();
    process.stdout.write(JSON.stringify({ errors: r.errors, warnings: r.warnings, counts: r.counts }));
  `;
  const command = 'node -e "require(\'./tests/validator.js\').validateData()"';
  try {
    const stdout = execFileSync(process.execPath, ['-e', script], {
      cwd: L.ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout);
    const categories = {};
    for (const warning of parsed.warnings) {
      const key = String(warning).replace(/:.*$/, '');
      categories[key] = (categories[key] || 0) + 1;
    }
    return {
      command,
      exitCode: 0,
      errors: parsed.errors.length,
      warnings: parsed.warnings.length,
      warningsByKind: categories,
      warningList: parsed.warnings,
      errorList: parsed.errors,
      counts: parsed.counts,
      authoritative: false,
      note: 'Preserved as the pre-R00.03 warning baseline. Its reachability BFS follows only next/choices, so nodes behind branch/call/minigame edges are reported unreachable. The strict graph in content-graphs.json is authoritative.',
    };
  } catch (e) {
    return { command, exitCode: e.status === undefined ? null : e.status, error: e.message, authoritative: false, note: 'Legacy validator could not be run.' };
  }
}

function readBaseline(file = path.join(L.ROOT, BASELINE_REL)) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { state: 'absent', present: false, data: null, error: null };
    return { state: 'unreadable', present: true, data: null, error: `cannot read ${BASELINE_REL}: ${e.message}` };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { state: 'unreadable', present: true, data: null, error: `${BASELINE_REL} is not valid JSON: ${e.message}` };
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.entries)) {
    return { state: 'unreadable', present: true, data: null, error: `${BASELINE_REL} has no entries array` };
  }
  const invalid = data.entries.find((entry) => !entry || typeof entry.key !== 'string' ||
    !Object.prototype.hasOwnProperty.call(SEVERITY_RANK, entry.severity));
  if (invalid) {
    return { state: 'unreadable', present: true, data: null, error: `${BASELINE_REL} contains an entry without a string key and a known severity` };
  }
  return { state: 'ok', present: true, data, error: null };
}

function compareBaseline(issues, baseline) {
  const current = new Map(issues.map((issue) => [issue.key, issue]));
  const base = {
    path: BASELINE_REL,
    state: baseline.state,
    present: baseline.present,
    exists: baseline.present,
    entries: 0,
    newIssues: issues.filter((issue) => issue.severity !== 'info'),
    escalated: [],
    resolved: [],
    policy: BASELINE_POLICY,
  };
  if (baseline.state === 'absent') {
    return {
      ...base,
      instruction: 'Run node tools/content/validate.js --update-baseline once to record the current warnings/known issues as the R00.03 baseline. Until then every current warning/error counts as new.',
    };
  }
  if (baseline.state === 'unreadable') {
    return {
      ...base,
      error: baseline.error,
      instruction: 'Repair or delete the warning baseline, then run node tools/content/validate.js --update-baseline to record the current known set. An unreadable baseline cannot waive warnings.',
    };
  }
  const known = new Map((baseline.data.entries || []).map((entry) => [entry.key, entry]));
  const newIssues = [];
  const escalated = [];
  for (const issue of issues) {
    const entry = known.get(issue.key);
    if (!entry) { if (issue.severity !== 'info') newIssues.push(issue); continue; }
    if (SEVERITY_RANK[issue.severity] > SEVERITY_RANK[entry.severity]) escalated.push({ ...issue, previousSeverity: entry.severity });
  }
  const resolved = [...known.keys()].filter((key) => !current.has(key));
  return {
    ...base,
    state: 'ok',
    updatedAt: baseline.data.generatedAt || null,
    entries: (baseline.data.entries || []).length,
    newIssues,
    escalated,
    resolved,
  };
}

function computeBlocking({ strict, sourceOk, baseline, hasErrors }) {
  const failing = (baseline.newIssues || []).filter((issue) => issue.severity !== 'info');
  const escalated = baseline.escalated || [];
  if (!sourceOk) return true;
  if (baseline.state === 'unreadable') return true;
  if (strict) return hasErrors || failing.length > 0 || escalated.length > 0;
  return failing.length > 0 || escalated.length > 0;
}

function writeBaseline(result) {
  const entries = result.issues.map((issue) => ({
    key: issue.key, severity: issue.severity, code: issue.code, family: issue.family, ref: issue.ref,
  })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  L.writeJson(BASELINE_REL, {
    schemaVersion: 1,
    milestone: 'R00',
    task: 'R00.03 — content validation baseline',
    generatedAt: new Date().toISOString(),
    contentHash: result.contentHash,
    command: 'node tools/content/validate.js --update-baseline',
    note: 'Records the current known content warnings/defects at R00.03 time. New warnings or severity escalations block validation.',
    entries,
  });
}

function writeMarkdown(report) {
  const lines = [];
  lines.push('# R00.03 Content Validation');
  lines.push('');
  lines.push(`Generated by \`node tools/content/validate.js\` on ${report.generatedAt}.`);
  lines.push(`Content hash: \`${report.contentHash}\` (${report.contentFileCount} files).`);
  const source = report.sourceIntegrity;
  lines.push(`Source integrity: **${source.ok ? 'pass' : 'FAIL'}** against \`${source.revision}\` (manifest SHA-256 \`${source.baselineSha256}\`, ${source.approvedChanges.length} approved file changes).`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push('| Severity | Count |');
  lines.push('| --- | ---: |');
  lines.push(`| error | ${report.summary.bySeverity.error || 0} |`);
  lines.push(`| warning | ${report.summary.bySeverity.warning || 0} |`);
  lines.push(`| info | ${report.summary.bySeverity.info || 0} |`);
  lines.push('');
  const baseline = report.baseline;
  const baselineLabel = baseline.state === 'ok'
    ? `\`${baseline.path}\` (${baseline.entries} entries${baseline.updatedAt ? ', updated ' + baseline.updatedAt : ''})`
    : baseline.state === 'unreadable'
      ? `\`${baseline.path}\` unreadable (${baseline.error})`
      : 'absent (bootstrap state)';
  lines.push(`Baseline: ${baselineLabel}. ` +
    `New ${baseline.newIssues.length}, escalated ${(baseline.escalated || []).length}, resolved ${baseline.resolved.length}.`);
  if (baseline.error) lines.push(`Baseline error: ${baseline.error}`);
  if (baseline.instruction) lines.push(`Baseline action: ${baseline.instruction}`);
  lines.push(`Blocking: **${report.blocking ? 'yes' : 'no'}**.`);
  if (baseline.policy) lines.push(`Baseline policy: ${baseline.policy}`);
  lines.push('');
  lines.push('## Issues by code');
  lines.push('');
  lines.push('| Code | error | warning | info |');
  lines.push('| --- | ---: | ---: | ---: |');
  for (const code of Object.keys(report.summary.byCode).sort()) {
    const counts = report.summary.byCode[code];
    lines.push(`| ${code} | ${counts.error || 0} | ${counts.warning || 0} | ${counts.info || 0} |`);
  }
  lines.push('');
  const notable = report.issues.filter((issue) => issue.severity !== 'info');
  if (notable.length) {
    lines.push('## Errors and warnings');
    lines.push('');
    for (const issue of notable.slice(0, 150)) {
      lines.push(`- **${issue.severity}** \`${issue.code}\` (${issue.family}) — ${issue.message}${issue.ref ? ` [${issue.ref}]` : ''}`);
    }
    if (notable.length > 150) lines.push(`- … ${notable.length - 150} more in content-validation.json`);
    lines.push('');
  }
  if (baseline.newIssues.length) {
    lines.push('## New since baseline');
    lines.push('');
    for (const issue of baseline.newIssues.slice(0, 100)) lines.push(`- **${issue.severity}** \`${issue.code}\` — ${issue.message}`);
    lines.push('');
  }
  if ((baseline.escalated || []).length) {
    lines.push('## Severity escalations');
    lines.push('');
    for (const issue of baseline.escalated) lines.push(`- \`${issue.code}\` ${issue.previousSeverity} -> ${issue.severity}: ${issue.message}`);
    lines.push('');
  }
  if (report.legacyValidator) {
    lines.push('## Preserved legacy warnings');
    lines.push('');
    if (report.legacyValidator.error) lines.push(`- Legacy validator failed: ${report.legacyValidator.error}`);
    else lines.push(`- tests/validator.js: ${report.legacyValidator.errors} errors, ${report.legacyValidator.warnings} warnings (${Object.entries(report.legacyValidator.warningsByKind).map(([k, v]) => k + ': ' + v).join('; ')}). ${report.legacyValidator.note}`);
    lines.push('');
  }
  lines.push('## Diagnostics (info)');
  lines.push('');
  const infos = report.issues.filter((issue) => issue.severity === 'info');
  for (const issue of infos.slice(0, 100)) lines.push(`- \`${issue.code}\` (${issue.family}) — ${issue.message}`);
  if (infos.length > 100) lines.push('- … more in content-validation.json');
  lines.push('');
  lines.push('## Validation limitations');
  lines.push('');
  for (const limitation of report.limitations) lines.push(`- ${limitation}`);
  lines.push('');
  lines.push('## Verification commands');
  lines.push('');
  lines.push('```');
  lines.push('node tools/content/inventory.js');
  lines.push('node tools/content/validate.js');
  lines.push('node tools/content/validate.js --update-baseline   # accept the current known set');
  lines.push('node tools/content/validate.js --strict            # fail on any error, baselined or not');
  lines.push('# Risk: node tools/migration/source-manifest.js overwrites reports/phase-a/r00/source-manifest.json,');
  lines.push('# the immutable provenance baseline pinned by source-integrity.js. It is not part of content validation.');
  lines.push('```');
  lines.push('');
  return L.writeText(`${L.REPORT_DIR}/content-validation.md`, lines.join('\n') + '\n');
}

function main() {
  const args = new Set(process.argv.slice(2));
  const ctx = L.loadContent();
  if (ctx.loadError) {
    console.error('Data layer failed to load:', ctx.loadError.message);
    process.exitCode = 1;
    return;
  }
  const built = Inv.buildInventory(ctx);
  const { report, issues } = runChecks(ctx, built);
  report.schemaVersion = 1;
  report.milestone = 'R00';
  report.task = 'R00.03 — content validation';
  report.generatedAt = new Date().toISOString();
  report.contentHash = ctx.contentHash;
  report.contentFileCount = ctx.fileCount;
  report.repository = L.repositoryRevision();
  report.load = {
    warnings: ctx.loadWarnings,
    parseErrors: ctx.parseErrors,
    duplicateJsonKeys: ctx.duplicateKeys,
    dataLayerModules: ctx.loadedModules,
    error: ctx.loadError ? ctx.loadError.message : null,
  };
  report.save = {
    stateVersion: ctx.saveSchema && ctx.saveSchema.stateVersion,
    migrationTarget: ctx.saveSchema && ctx.saveSchema.migration.toVersion,
    payloadFields: ctx.saveSchema && ctx.saveSchema.payload.fields,
    metaFields: ctx.saveSchema && ctx.saveSchema.metaFields,
    photoCap: L.maxPhotos(),
  };
  report.legacyValidator = args.has('--no-legacy') ? null : runLegacyValidator();
  if (report.legacyValidator && !report.legacyValidator.error) {
    report.issues.unshift({
      key: 'legacy.validator-warnings|tests/validator.js',
      severity: 'info',
      code: 'legacy.validator-warnings',
      family: 'dialogue',
      message: `tests/validator.js preserved warning baseline: ${report.legacyValidator.warnings} warnings (${Object.entries(report.legacyValidator.warningsByKind).map(([kind, n]) => kind + ': ' + n).join('; ')}); strict graph finds ${built.graphs.dialogue.totals.unreachableNodes} unreachable nodes.`,
      ref: 'tests/validator.js',
    });
    report.summary = summarize(report.issues);
  }

  // Source integrity is a mandatory gate, not an issue a warning baseline can waive.
  const baselinable = issues.list.filter((issue) => issue.code !== 'source.integrity');
  report.baseline = compareBaseline(baselinable, readBaseline());
  if (args.has('--update-baseline') && report.sourceIntegrity.ok) {
    writeBaseline({ issues: baselinable, contentHash: ctx.contentHash });
    report.baseline = compareBaseline(baselinable, readBaseline());
    report.baseline.updated = true;
  }

  const failing = (report.baseline.newIssues || []).filter((issue) => issue.severity !== 'info');
  const escalated = report.baseline.escalated || [];
  const hasErrors = (report.summary.bySeverity.error || 0) > 0;
  report.blocking = computeBlocking({
    strict: args.has('--strict'),
    sourceOk: report.sourceIntegrity.ok,
    baseline: report.baseline,
    hasErrors,
  });

  L.writeJson(`${L.REPORT_DIR}/content-validation.json`, report);
  writeMarkdown(report);

  const s = report.summary.bySeverity;
  console.log(`Content validation: ${s.error || 0} errors, ${s.warning || 0} warnings, ${s.info || 0} info`);
  const baselineLabel = report.baseline.state === 'ok' ? `${report.baseline.entries} entries` : report.baseline.state;
  console.log(`Baseline: ${baselineLabel} — new ${report.baseline.newIssues.length}, escalated ${escalated.length}, resolved ${report.baseline.resolved.length}`);
  if (report.baseline.error) console.error(`Warning baseline unreadable: ${report.baseline.error}`);
  for (const { ref, message } of report.sourceIntegrity.problems.slice(0, 10)) console.log(`  SOURCE ${ref}: ${message}`);
  for (const issue of report.baseline.newIssues.slice(0, 10)) console.log(`  NEW ${issue.severity} ${issue.code}: ${issue.message}`);
  if (report.legacyValidator) console.log(`Preserved legacy warnings: ${report.legacyValidator.warnings === undefined ? 'n/a' : report.legacyValidator.warnings} (tests/validator.js)`);
  console.log(`Wrote:\n  ${L.REPORT_DIR}/content-validation.json\n  ${L.REPORT_DIR}/content-validation.md`);
  if (report.blocking) {
    if (!report.sourceIntegrity.ok) console.error('Source integrity failed. The warnings baseline cannot waive these failures.');
    else if (report.baseline.state === 'unreadable') console.error('Validation is blocking: the warning baseline is unreadable. Repair or delete it, then run --update-baseline to accept the current known set.');
    else console.error('Validation is blocking. Inspect the report; use --update-baseline only to accept the current known set.');
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { runLegacyValidator, readBaseline, compareBaseline, computeBlocking };
