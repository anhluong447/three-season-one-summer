# Rollback — returning to the legacy game or to an earlier Phase A checkpoint

Status: Phase A.1 handoff. This document covers how to stop using the native runtime, how to return
to a previous local checkpoint, and what a rollback cannot undo. Nothing in Phase A.1 destroyed or
rewrote legacy content; the rollback paths below are ordinary route/git/storage operations.

## 1. What is authoritative now

| Surface | Writer | Path |
| --- | --- | --- |
| Native game (default) | `EngineRuntime` behind one `GameSession` | `/` served from `foundation/dist` |
| Legacy compatibility shell | legacy artifact inside a same-origin iframe | `/?mode=legacy` |
| Legacy artifact on its own route | legacy artifact | `/legacy/artifact.html` |
| Repository legacy game | untouched V2 files | root `Three Seasons_ One Summer.html`, `index.html`, `js/`, `data/`, `vendor/` |

The native runtime never fetches, frames or executes the legacy artifact, and the legacy shell never
writes native state. Rolling back the runtime is therefore a route change, not a data migration.

## 2. Save data

| Namespace | Purpose |
| --- | --- |
| `threeSeasons.renaissance.save.<slot>` | native writes (`auto`, `1`, `2`, `3`) |
| `threeSeasons.save.<slot>` | legacy keys, read-only fallback |

- Deleting a native save writes a tombstone under the native key. Legacy bytes are never removed.
- A native save is the legacy V2 envelope (`meta` + `state`), produced by
  `src/domain/save/codec.ts`; a legacy build reading that payload sees the same state shape.
- Rolling back therefore keeps both namespaces intact. Do not clear site data as part of a rollback;
  there is no migration step to undo.
- Bounded import (`decodeEnvelope`) never writes before validation, so a failed import leaves stored
  bytes unchanged.

## 3. Roll back to the legacy game (no git operation)

1. Serve the built app: `cd foundation && npm run build && npm run preview`, open
   `http://127.0.0.1:4173/?mode=legacy`.
2. Or serve the untouched repository HTML directly: `cd foundation && npm run serve:legacy`, open
   `http://127.0.0.1:5180/` (default host/port; `--port`/`--host` override).
3. Or open the repository-root single-file game without any server.

The legacy route and the repository HTML are the pre-Renaissance game; no native code runs on either.

## 4. Roll back the local branch

All Phase A.1 work is local to `renaissance/phase-a1`; nothing was pushed or merged into `main`.

```bash
git log --oneline main..renaissance/phase-a1
```

| Checkpoint | Contents |
| --- | --- |
| `e41a6e5` a1-contracts | native contract paths, save-safety bounds |
| `73277ff` a1-native-slice | native composition root, single writer, thin playable slice |
| `0063eac` a1-playable | full native feature integration, save UI |
| `6b13dc8` a1-qualification | parity inventory, browser E2E, coverage, asset audit |
| `593a94e` a1-verify | phase-a1 verification aggregate, asset qualification wiring |
| `a1-handoff` | clean-checkout evidence, Phase B handoff, final report |

- Abandon everything: `git checkout main && git branch -D renaissance/phase-a1`.
- Return to one checkpoint: `git reset --hard <sha>` on the branch (this discards later local
  commits; no remote exists to reconcile with).
- Keep evidence: `reports/phase-a1/` is committed with each checkpoint, so a discarded commit can be
  inspected with `git show <sha>:reports/phase-a1/final.md`.

After any checkout, rebuild before serving: `cd foundation && npm ci && npm run build`. Verify with
`npm run verify:core`, and remove stale build output if the commit changes entry points.

## 5. Roll back content or assets

- Authored content under `data/` was never rewritten by Phase A.1. It is pinned by the R00 manifest
  and re-checked by `npm run content:validate` (69 records, 3 baselined warnings).
- Assets are declared in `art/manifests/assets.json` (22 entries, hashes). Reverting the manifest and
  the promoted files, then running `npm run verify:assets`, restores and re-proves the previous set.
- The legacy artifact is pinned in `foundation/web/public/legacy/artifact.manifest.json`;
  `node foundation/web/tools/build-legacy-artifact.mjs --check` proves the bytes without writing.
  Do not regenerate the artifact during a rollback unless the composed sources changed.

## 6. What a rollback does not do

- It does not restore deleted native saves (tombstones are intentional) and does not touch legacy keys.
- It does not remove `foundation/dist/` or `node_modules/`; delete them if a stale build is suspected.
- It does not undo Phase B asset purchases or art decisions — none were made in Phase A.1.
- No asset is aesthetically approved, so no approval can be "withdrawn" by a rollback.

## 7. Confirmation after rollback

Run from `foundation/`:

| Command | Expected |
| --- | --- |
| `npm ci` | exit 0, lockfile unchanged |
| `npm run verify:core` | exit 0; evidence in `reports/phase-a1/verification/core.json` |
| `npm run test:e2e` | exit 0; legacy route still serves the pinned artifact |

If `verify:core` fails on a clean checkout, the checkout itself is suspect — compare
`git status --porcelain` and the recorded `repository.commit` in the verification report.
