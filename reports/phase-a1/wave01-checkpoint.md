# Wave 0–1 checkpoint

Status: **A1-1 and A1-4 gates PASS**. Wave 2 (`A.1.02`) not started. Commit: local `a1-contracts` on
`renaissance/phase-a1` (not pushed, not merged).

## Baseline

`.gitattributes` reproduces the pinned mixed line endings and hashes. A fresh isolated worktree passed legacy tests, content validation, asset verification, build and the legacy browser shell. Historical V1 artifacts were separately supplied and hash-verified; they are not recoverable from the Git checkout alone. See `baseline.json`, `baseline.md` and `docs/adr/ADR-012-gameplay-baseline-v2.md`.

## Contract (A1-1)

The mutable native game is private (`EngineRuntime` mutable fields are ECMAScript-private); album removal uses the `removePhoto` session command; command facts use one publication path; minigames have input-driven machine settlement and projections. The five `ContractReview` defects are fixed and covered by regressions:

- villager favor rewards run once (completed flag gates delivery);
- minigame initialisation commits once, settling neutrally inside the accepted command if the machine cannot be built;
- a rejected command no longer closes the authored menu;
- malformed command objects and facade payloads are `invalid-payload` without dereference;
- a race settles at its own deadline when a frame crosses GO and the reaction window, and a produced result survives skip; photo ids are unambiguous (`stamp-counter`) with finite-clock normalisation.

New contract paths: `returnToTitle` (aborts dialogue/minigame without settlement, keeps state and saves, publishes `title` with no snapshot), `continueGame` plus `saveList()`/`latestSave()` (newest save by `meta.savedAt`), `moveFirstPerson`/`setFirstPerson` with `projection().world.fp`, and `attendAppointment` with engine availability checks and a heroine-menu option. `reports/phase-a1/action-ledger.json` records the updated rows and 44/44 bridge mappings.

## Save safety (A1-4)

Native deletion uses a single-key tombstone and preserves legacy bytes. Isolated browser localStorage tests cover native and legacy records, deletion, reload, recreation, corruption and injected quota/denied errors. The three `LastSaveReview` defects are fixed and covered:

- promise slot arrays are bounded to the four slot names (max one each) and deadline settlement takes the maximum without spreading the array;
- gameplay numeric bounds are enforced (integer day 1..31, money, stats, affection 0..100, inventory counts, playSlots, 32-bit rngState, relationship values 0..100) and the inclusive bounds decode;
- a malformed V1 supplied flag is rejected before promotion deletes or overwrites it.

Production save UI and browser-generated quota failures remain unverified (`A1-SAVE-01` stays PARTIAL).

## Evidence

`phase-a1-baseline-logs/` records baseline and integration command output. After the last code edit, run from `foundation/`:

| command | result |
| --- | --- |
| `npm run typecheck` | exit 0 (inner, web, tools) |
| `npm run lint` | exit 0, 55 files clean |
| `npm run arch:check` | exit 0, 55 files / 168 imports |
| `npm test` | exit 0: 12 architecture + 270 unit |
| `npm run test:parity` | exit 0, 23 tests |
| `npm run test:save:browser` | exit 0, 7 tests |
| `npm run test:assets` | exit 0, 53 tests |
| `npm run build` | exit 0 |
| `npm run test:legacy` | exit 0, 62 save-compatibility checks |
| `npm run content:validate` | exit 0 |
| `npm run assets:verify` | exit 0 |

`test:unit` includes the new `tests/application/r02/engineRegressions.test.ts` (4) and the extended engineRuntime (33), bridge (6), save (34), collect and minigame suites. Passing checks do not waive the remaining PARTIAL save-UI item.
