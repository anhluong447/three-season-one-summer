# Phase A.1 final report — A.1.08.04

**Status: `A1_INCOMPLETE` — `NATIVE_CORE_QUALIFIED`, `ASSET_PIPELINE_READY`, `VISUAL_REVIEW_PENDING`.**
Every A1 gate passes except A1-5, which is `PARTIAL` because measured coverage (80.92% statements,
67.55% branches) is below the aggregate's declared 90% / 85% targets; `npm run verify:phase-a1`
therefore exits 1. G-A8 has no human aesthetic signoff. Nothing else is red, and nothing was
widened, skipped or regenerated to look green.

Machine summary: `reports/phase-a1/final.json`. Per-step evidence:
`reports/phase-a1/verification/phase-a1.json`, `core.json`, `clean-checkout.json`.

## Checkpoint record (Section 9)

| Field | Value |
| --- | --- |
| Milestone / task | Phase A.1 Wave 5 — A.1.08.04 final handoff (A.1.08.01, .02, .03 included) |
| Baseline / current revision | V2 baseline pinned in R00; branch `renaissance/phase-a1`, commit `593a94e`, tree `af4a7da9e0caf30864d8ecd631f6a7515dae699c` at verification |
| Status | `A1_INCOMPLETE` (A1-5 PARTIAL, G-A8 NEEDS_REVIEW); local only, not pushed, not merged |
| What changed (why) | `foundation/tools/verify/phase-a1.ts` + `foundation/package.json` scripts (`verify:core`, `verify:phase-a1`); `src/main.ts` accepts `/?seed=<n>` (existing tests-only seed option) so browser runs are deterministic; `tests/integration/native-game.mjs` pins seed 15, re-plans interaction paths and reports a failure probe; `docs/PHASE_B_HANDOFF.md`; `docs/ROLLBACK.md`; `docs/BUILD_AND_TEST.md`, `docs/ENVIRONMENT.md` updated to the real commands; `reports/phase-a1/verification/{core,phase-a1,clean-checkout}.{json,md}`; this report and `final.json` |
| Behavior preserved / deliberate differences | Legacy content and V2 `data/`, `js/`, `vendor/`, `tools/` untouched; parity oracle unchanged; the native runtime is the default route and legacy stays reachable at `/?mode=legacy` and `/legacy/artifact.html` |
| Commands executed | See the command table below with exit codes |
| Tests passed / failed / skipped | 724 automated cases pass; 0 fail; 0 skipped in the aggregate profiles. `test:legacy` skips 3 historical-V1 parity cases when the untracked V1 artifact is absent (see A1-REPRO-01) |
| Evidence paths | `reports/phase-a1/{verification,parity,browser,assets}/`, `docs/{PHASE_B_HANDOFF,ROLLBACK,BUILD_AND_TEST}.md` |
| Architecture violations | 0 — `arch:check`: 69 files, 220 resolved imports, 0 allowlist entries; 13 negative fixtures pass |
| Storage / download totals | Asset source payload 88.4 MiB against the 300 MiB budget; 22 promoted GLBs; build output under gitignored `foundation/dist/` |
| Known issues and risk | A1-COV-01 (high), A1-QUAL-01 (high), A1-SAVE-01/A1-REPRO-01/A1-CONTENT-01/A1-RENDER-01 (medium), A1-CONTENT-02/A1-PERF-01/A1-DOCS-01 (low) — detail below |
| Next dependency and rollback | Phase B R04/R05 renderer on the contracts in `docs/PHASE_B_HANDOFF.md`; rollback per `docs/ROLLBACK.md` (branch-local checkpoints, no push) |

## What works now

- Native runtime is the default entry (`src/main.ts` → `src/bootstrap/createNativeGame.ts`): typed name
  and Start, authored intro, grid exploration with held-arrow movement, dialogue choices, social menus,
  shops, sleep, 11 maps with authored transitions, five minigames (fishing, race, quiz, cooking, piano),
  EN/VI locale, photo album, phone menus, settings, diagnostics counters and an authored ending.
- Save flow in the UI: manual slots, autosave, reload/Continue, export to portable JSON, import that
  resumes play without writing a slot, and deletion that writes a tombstone while leaving legacy bytes.
- Legacy compatibility path: `/?mode=legacy` boots the pinned artifact in a same-origin iframe;
  `/legacy/artifact.html` serves it alone. 20 legacy E2E checks pass with 0 page errors.
- Engineering gates: strict TS in three projects, AST lint, module boundary matrix with negative
  fixtures, 283 unit tests, 24 parity tests, 147 legacy `node:test` cases plus 62 save-compatibility
  checks, 53 asset-pipeline tests, versioned asset manifest with license/credits verification.

## What still runs legacy

Route `/?mode=legacy` and `foundation/web/public/legacy/artifact.html` only; the native runtime never
frames, fetches or executes the legacy artifact. The repository-root HTML game remains untouched and
openable without a server. `ContentCatalog` reads bundled V2 `data/`; nothing is authored twice.

## Verification commands (exact, measured)

| Command | Exit | Result |
| --- | --- | --- |
| `npm run typecheck` | 0 | inner, web and tools clean |
| `npm run lint` | 0 | 69 files, no violations |
| `npm run arch:check` | 0 | 69 files, 220 imports, 0 allowlist |
| `npm run test:architecture` | 0 | 1 file / 13 tests |
| `npm run test:unit` | 0 | 26 files / 283 tests |
| `npm run test:parity` | 0 | 3 files / 24 tests |
| `npm run test:legacy` | 0 | 12 files / 147 cases + 62 save-compat checks |
| `npm run content:validate` | 0 | 0 errors, 3 baselined warnings, 35 info; baseline 48 entries, new 0, escalated 0, resolved 10 |
| `npm run test:save:browser` | 0 | 1 file / 7 tests (real browser `localStorage`) |
| `npm run test:assets` | 0 | 6 files / 53 tests |
| `npm run verify:assets` | 0 | 22 manifest entries, 22 promoted GLBs validated, 38 candidates, 2 scene studies, 88.4/300 MiB |
| `npm run test:coverage` | 0 | 42 files; 80.92% statements, 67.55% branches, 89.27% functions, 85.71% lines |
| `npm run test:e2e:legacy` | 0 | 20 checks, 0 page errors |
| `npm run test:e2e:native` | 0 | 109 checks against the served production build |
| `npm run test:lifecycle` | 0 | 6 checks, 10 start/return cycles, 20 map changes |
| `npm run build` | 0 | production build of every `foundation/web/*.html` entry |
| `npm run verify:core` | 0 | all 11 core steps PASS with fresh evidence |
| `npm run verify:phase-a1` | 1 | every step PASS; exit 1 from coverage only: 80.92% < 90% statements, 67.55% < 85% branches |

Totals: 380 Vitest cases, 147 `node:test` cases, 62 save-compatibility checks, 135 browser checks —
724 automated cases, 0 failures.

## Gate matrix — A1-0 … A1-8

| Gate | Status | Basis |
| --- | --- | --- |
| A1-0 Baseline, content and scope | PASS | `content:validate` clean; pinned V2 provenance; 147 legacy cases |
| A1-1 Command/query contract and validation | PASS | typecheck, lint, architecture and unit suites |
| A1-2 Native runtime, single writer, isolated fallback | PASS | `arch:check`, strict build, single-writer counters in E2E |
| A1-3 Playability | PASS | 109 native E2E checks: 11 maps, 5 minigames, locale, ending |
| A1-4 Save safety, migration and deletion | PASS | 7 browser SaveStore tests + 62 save-compat checks (see A1-SAVE-01) |
| A1-5 Parity, route qualification and coverage | **PARTIAL** | 24 parity tests pass; coverage below declared target |
| A1-6 Browser E2E, lifecycle and network isolation | PASS | legacy 20, native 109, lifecycle 6 checks; no CDN |
| A1-7 Asset qualification and 11-map gap plan | PASS | 22/22 classified, budget + gap plan present; no aesthetic signoff |
| A1-8 Clean checkout reproduction and strict aggregate | PASS | fresh worktree at `593a94e`, `verify:core` exit 0, removed |

## Gate matrix — G-A0 … G-A10 (Section 7.2)

| Gate | Status | Basis |
| --- | --- | --- |
| G-A0 Source preservation | PASS | manifest/provenance pins, content untouched, 147 legacy cases |
| G-A1 Architecture | PASS | 0 violations, 0 allowlist, negative fixtures fail when they should |
| G-A2 Content | PASS | 0 errors, 3 baselined warnings, 35 info |
| G-A3 Gameplay | PASS | C001–C037 differential, 10 deterministic 30-day playthroughs |
| G-A4 Save | PARTIAL | V1 load, RNG/event continuation, tombstone deletion proven; production quota/denied UI partly covered |
| G-A5 UI/runtime | PASS | real-browser native, legacy and lifecycle suites against the served build |
| G-A6 Asset provenance | PASS | license gates, credits reproducibility, 38 candidates, no secrets/accounts |
| G-A7 Asset runtime | PASS | 22 GLBs re-read and validated, 2 scene studies, SwiftShader preview captures |
| G-A8 Art coherence | NEEDS_REVIEW | contact sheets and budgets exist; no human aesthetic approval |
| G-A9 Build | PASS | two lockfile installs, static build, no runtime CDN, reproduced from a clean worktree |
| G-A10 Handoff | PASS | contracts, rollback, commands, ADRs, migration ledger, this report |

## Coverage (measured, not targeted)

`reports/phase-a1/parity/coverage-summary.json`, 42 files under `src/domain` + `src/application`:
statements 80.92%, branches 67.55%, functions 89.27%, lines 85.71%. Targets declared in
`foundation/tools/verify/phase-a1.ts`: 90% / 85%. Vitest configures no threshold, so no gate was
lowered to pass; A1-5 stays `PARTIAL` and the aggregate exits non-zero.

## Save safety

- Namespaces: `threeSeasons.renaissance.save.<slot>` (writer) and `threeSeasons.save.<slot>`
  (legacy, read-only fallback). A native save is the legacy V2 envelope (`meta` + `state`).
- Native deletion writes a tombstone; legacy bytes are never removed. Import validates through bounded
  `decodeEnvelope` (size/depth/test limits, ordered reasons) before any write, and resumes play without
  writing a slot. Export is read-only. V1 → V2 promotion is verbatim.
- Proven in-memory and in isolated browser `localStorage`; `A1-SAVE-01` keeps production UI
  quota/denied handling `PARTIAL`.

## Assets

22 kits in `art/manifests/assets.json` against 22 manifest entries: 4 `BENCHMARK_FIXTURE`
(>100k triangles or >3 MiB runtime), 16 `STYLIZATION_REQUIRED`, 2 `NEEDS_REVIEW`. Every asset keeps
`aestheticApproval: NEEDS_REVIEW`; no art is approved or claimed distribution-ready beyond its
license record. Source payload 88.4 MiB / 300 MiB. Budgets, style review, license re-verification and
the 11-map gap plan live in `reports/phase-a1/assets/`. No desktop GPU, FPS or memory claim is made;
SwiftShader preview captures only prove decoder compatibility.

## Clean checkout reproduction (A.1.08.01)

Fresh detached worktree at `593a94e` (909 tracked files, clean `git status`), then `npm ci` in
`foundation` and in `tools/migration` (both lockfiles unchanged), then `npm run verify:core` →
exit **0**, all 11 steps PASS (46 s). Worktree removed with `git worktree remove --force` +
`git worktree prune`; `git worktree list` shows only the five pre-existing worktrees.

Two prerequisites a bare checkout does not satisfy (A1-REPRO-01): `tools/migration` needs its own
install (`parse5` for `tests/legacy/minigames`), and `test:legacy` covers two untracked, gitignored
historical artifacts that must be supplied and hash-verified — `Three Seasons_ One Summer.html`
(5,407,915 bytes, sha256 `575ef2f3d28017c4566cd31e43aab1b9b60284a748ff6e91bb54233f25697483`) and
`Three Seasons_ One Summer.html.pre_overhaul_bak` (1,761,090 bytes, sha256
`a5e89196edf3e80129981b5439f716ee477126c39453c05647adcc463a602392`). With them the reproduction is
byte-identical and deterministic. Without them a first attempt failed `test:legacy` (exit 1) — that
failure is recorded in `clean-checkout.json`, not hidden.

## Deviations

1. Coverage target not met and not lowered: A1-5 `PARTIAL`, aggregate exit 1.
2. `verify:assets` evidence freshness: an earlier aggregate run (`6b13dc8`) recorded FAIL because the
   qualification report was not rewritten inside the step; the committed runner now records the
   regeneration and the evidence hash. No gate was relaxed — `verify:assets` still has to succeed.
3. Clean-checkout evidence records the two installs and the two supplied artifacts instead of claiming
   a bare clone reproduces everything.
4. Aesthetic approval is absent by design; no mechanical check substitutes for it.
5. `test:e2e:native` failed twice in aggregate runs at `walking to Mira opens her authored social
   menu`, always with `Day 1 · Afternoon · rain · Beach & Track`, and passed on other runs. Root
   cause: the browser start drew its new-game seed from the platform RNG, so weather changed per run,
   and `data/npc_schedules.json` moves Mira to the **cafe** (afternoon) and **arcade** (morning) when
   it rains — the suite hard-coded her dry-weather beach posts. Fixed by wiring the existing
   tests-only `seed` option to `/?seed=<n>` in `src/main.ts` and pinning `seed=15` in the E2E (days
   1–3 forecast `sunny`); the suite then reaches the afternoon social menu, the morning beach race and
   the library quiz deterministically. The harness also now re-plans an interaction path from the live
   position and reports a `probe` (map, actor cell, player cell, phase) on failure. No assertion was
   weakened or skipped.

## Known gaps and risk

| ID | Severity | Gap |
| --- | --- | --- |
| A1-COV-01 | high | coverage 80.92% / 67.55% below 90% / 85% targets |
| A1-QUAL-01 | high | no aesthetic signoff; 16 kits need stylization, 4 are fixtures, 2 need review |
| A1-SAVE-01 | medium | production UI quota/denied paths partly covered |
| A1-REPRO-01 | medium | `test:legacy` needs `tools/migration` install plus two untracked pinned artifacts |
| A1-CONTENT-01 | medium | 10 of 15 endings reachable only via fixtures; no natural rival `lost_*` route |
| A1-CONTENT-02 | low | piano route precondition is fixture-driven, not natural |
| A1-RENDER-01 | medium | no 3D renderer, audio engine or character adapter; DOM grid world |
| A1-PERF-01 | low | no GPU/FPS measurement |
| A1-DOCS-01 | low | `ROLLBACK.md` names the handoff checkpoint `a1-handoff` without its hash |

## Not run and why

- Aesthetic review: human-only, not produced by any command.
- GPU/FPS: no hardware profiling was requested or possible here; preview used SwiftShader.
- Browser coverage on Firefox/Safari: only the host Chrome/Edge path is exercised.
- Three historical-V1 parity cases: skipped when `.pre_overhaul_bak` is absent; when supplied, they run
  and pass.
- Production deployment: out of scope; everything is local, no push, no merge to `main`.

## Reproduction from a clean checkout

```bash
cd foundation && npm ci
cd ../tools/migration && npm ci
cp "../Three Seasons_ One Summer.html" "../Three Seasons_ One Summer.html.pre_overhaul_bak" ..   # pinned, untracked
cd ../foundation && npm run build && npm run preview     # http://127.0.0.1:4173/
#   /                     native runtime
#   /?mode=legacy         legacy compatibility shell
#   /legacy/artifact.html legacy artifact alone
npm run verify:core        # exit 0
npm run verify:phase-a1    # exit 1 on coverage only
```

Screenshots: `reports/phase-a1/browser/screenshots/{home,square,beach,riverside,shrine,arcade,city,cafe,hotel,library}.png`,
`native-minigame.png`, `native-ending.png`; legacy shell capture at
`reports/phase-a/bridge/shell-exploration.png`.

## Next dependency and rollback

Phase B starts from `docs/PHASE_B_HANDOFF.md` (session/command contract, `ContentCatalog`,
`GridToWorld`, save envelope, `AssetRegistry`, renderer constraints). Rollback paths, save namespaces
and checkpoint history are in `docs/ROLLBACK.md`; every gate above is reproducible with the commands
listed here.
