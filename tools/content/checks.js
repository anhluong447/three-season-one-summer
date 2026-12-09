/* tools/content/checks.js  —  R00.03 validation orchestrator */
'use strict';

const L = require('./lib');
const { Issues, buildIndexes, walkRaw, checkCondition, checkEffect, isObject, checkDuplicates, checkCharacters } = require('./checks-core');
const { checkSourceIntegrity } = require('./source-integrity');
const world = require('./checks-world');

// Keys whose value the runtime hands to Effects.run(). `effectsOnBelief` is a
// map of heroine -> relationship deltas, not effect strings, and is checked as
// such by world.checkWorldData.
const EFFECT_LIST_KEYS = new Set(['effects', 'effectsOnComplete', 'effectsOnMiss', 'effectsOnCancel']);

function checkEffectsAndConditions(issues, ctx, idx) {
  const effectStats = {};
  const flagWrites = new Set();
  const flagsRead = new Set();
  const conditionCount = { conditions: 0, leaves: 0 };

  walkRaw(ctx, (value, trail) => {
    if (!isObject(value)) return;
    for (const [key, item] of Object.entries(value)) {
      if (key === 'cond' || key === 'when') {
        if (typeof item === 'string' || Array.isArray(item) || isObject(item)) {
          conditionCount.conditions++;
          conditionCount.leaves += L.conditionLeaves(item).length;
          checkCondition(issues, ctx, idx, item, `${trail}.${key}`, flagsRead);
        }
      }
      if (EFFECT_LIST_KEYS.has(key) && item) {
        // Runtime Effects.run() wraps a scalar effect in an array, so validate both forms.
        const list = Array.isArray(item) ? item : key === 'effects' ? [item] : [];
        list.forEach((effect, index) => checkEffect(
          issues, ctx, idx, effect,
          Array.isArray(item) ? `${trail}.${key}[${index}]` : `${trail}.${key}`,
          effectStats, flagWrites,
        ));
      }
    }
  });

  const runtimeFlags = L.runtimeFlagWrites();
  const dataSet = new Set(flagWrites);
  const written = new Set([...runtimeFlags.literal, ...dataSet]);
  const unresolved = [...flagsRead].filter((name) => {
    if (written.has(name)) return false;
    for (const prefix of runtimeFlags.prefixes) if (name.startsWith(prefix)) return false;
    return true;
  }).sort();
  if (unresolved.length) {
    issues.info('flag.read-never-written', 'conditions', `flags read by conditions but never written in data or js/: ${unresolved.join(', ')}`, 'flags');
  }
  return {
    effectCommands: effectStats,
    conditionLeaves: conditionCount,
    flags: {
      read: [...flagsRead].sort(),
      writtenInData: [...dataSet].sort(),
      runtimeLiterals: runtimeFlags.literal,
      runtimePrefixes: runtimeFlags.prefixes,
      readNeverWritten: unresolved,
    },
  };
}

function summarize(issues) {
  const bySeverity = { error: 0, warning: 0, info: 0 };
  const byCode = {};
  for (const issue of issues) {
    bySeverity[issue.severity] = (bySeverity[issue.severity] || 0) + 1;
    const entry = byCode[issue.code] || (byCode[issue.code] = { error: 0, warning: 0, info: 0 });
    entry[issue.severity]++;
  }
  return { bySeverity, byCode };
}

const LIMITATIONS = [
  'Condition validation checks grammar, path roots and enum values, but cannot prove that a runtime state combination is reachable.',
  'Reachability is a static walk over declared edges (branch/call/minigame included); condition-gated branches can still be dead in practice. Unreachable nodes are informational.',
  'Dialogue node cycles are diagnostics; call cycles are warnings because DialogueManager has a 500-step loop guard.',
  'Effect semantics are checked against data ids (heroine/item/map/spawn/ending/promise/rumor/memory/scar) plus audio/fx keys; numeric balance is out of scope.',
  'Missing vi keys are intentional English fallback (Strings.get); reported as info with per-family counts. Stale extra vi keys are warnings because no current key can select them; extra keys that match code-built keys (map.<id>.kicker, villager.<id>.name) are informational overrides.',
  'Decor model ids (`m`) are inventoried but not validated against the Three.js builders in js/game/Models.js.',
  'Art/audio slots are placeholders by design; only non-null paths are checked for file existence.',
  'The data layer runs in a vm without DOM, WebAudio or input; that context isolates the data layer for convenience but is not a security boundary and executes the checkout\'s own js/core JavaScript with full host privileges, so only audit a trusted checkout. Browser-only behaviour belongs to R00.04.',
  'Save fields are introspected from GameState.defaults()/SaveManager; round-trip fixtures belong to R00.06.',
  'Legacy tests/validator.js warnings are preserved in the validation report but not treated as current defects (its BFS ignores branch/call/minigame edges).',
  'The historical `Three Seasons_ One Summer.html.pre_overhaul_bak` artifact (V1, 48 dialogue records) is labeled read-only and is not parsed here; its extraction belongs to Provenance (R00.01/R00.02).',
];

function runChecks(ctx, built) {
  const issues = new Issues();
  const idx = buildIndexes(ctx);
  const { graphs } = built;

  for (const parseError of ctx.parseErrors) issues.error('json.parse', 'files', `invalid JSON: ${parseError.message}`, parseError.path);
  for (const duplicate of ctx.duplicateKeys) issues.error('json.duplicate-key', 'files', `duplicate object key "${duplicate.key}" at line ${duplicate.line}`, duplicate.path);
  for (const warning of ctx.loadWarnings) issues.warn('data.load-warning', 'files', warning, 'TS.Data.loadFiles');
  if (ctx.loadError) issues.error('data.load', 'files', ctx.loadError.message, 'TS.Data.loadFiles');

  const sourceIntegrity = checkSourceIntegrity(ctx.dataFiles, L.sourceManifest());
  for (const { ref, message } of sourceIntegrity.problems) issues.error('source.integrity', 'files', message, ref);

  checkDuplicates(issues, ctx);
  checkCharacters(issues, ctx, idx);
  world.checkMaps(issues, ctx, idx, graphs);
  world.checkDialogues(issues, ctx, idx, graphs);
  world.checkEvents(issues, ctx, idx);
  world.checkEndings(issues, idx);
  world.checkActivities(issues, idx);
  world.checkMinigames(issues, idx);
  world.checkPromises(issues, ctx, idx);
  world.checkWorldData(issues, ctx, idx);
  world.checkConfig(issues, idx);
  world.checkAmbientGlobal(issues, ctx, idx);
  const references = checkEffectsAndConditions(issues, ctx, idx);
  world.checkStrings(issues, ctx, idx);
  world.checkSave(issues, ctx);
  const assets = world.checkAssets(issues, ctx);

  if (idx.fxNames.size === 0) issues.info('limitation.fx', 'effects', 'FX method names could not be parsed from js/game/FX.js; fx references were not checked', 'js/game/FX.js');
  issues.info('legacy.reachability', 'dialogue', `strict graph: ${graphs.dialogue.totals.unreachableNodes} unreachable dialogue nodes, ${graphs.dialogue.totals.cycles} cycles, ${graphs.dialogue.totals.callEdges} call edges. The legacy tests/validator.js reachability BFS ignores branch/call/minigame edges.`, 'dialogue.reachability');

  return {
    report: {
      summary: summarize(issues.list),
      issues: issues.list,
      sourceIntegrity,
      references,
      assets,
      limitations: LIMITATIONS,
    },
    issues,
  };
}

module.exports = { runChecks, summarize, LIMITATIONS };
