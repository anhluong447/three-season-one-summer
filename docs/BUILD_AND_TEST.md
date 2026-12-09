# Build and Test — Phase A.1 commands, evidence and failure rules

Status: Phase A.1 handoff. Every command below exists in a committed manifest
(`foundation/package.json`, `tools/migration/package.json`) and exits non-zero on failure. Nothing
here swallows an error. Run commands from `foundation/` unless the row shows another prefix.

## 1. Prerequisites

| Item | Requirement | Verified on this host |
| --- | --- | --- |
| Node | `>=22.12.0` (declared in `foundation/package.json`) | `24.14.1` (Git Bash) |
| npm | ships with Node; lockfile format 3 | `11.11.0` |
| OS | any; scripts use `node:` APIs only | Windows 10.0.26300 x64 |
| Browser (browser tests only) | Chrome or Edge; `TS_BROWSER_EXE` overrides discovery | Edge `160.0.4443.8` |

Two installs, both committed and lockfile-pinned:

```bash
cd foundation && npm ci          # app, toolchain, tests, asset pipeline (88 packages)
cd tools/migration && npm ci     # R00 extraction tooling: parse5 8.0.0 (2 packages)
```

`test:legacy` also reads two untracked, gitignored historical artifacts that a fresh clone does not
contain: `Three Seasons_ One Summer.html` and `Three Seasons_ One Summer.html.pre_overhaul_bak`.
Supply the pinned bytes (sizes and sha256 in `reports/phase-a1/verification/clean-checkout.md`) or
those provenance cases fail; hash verification is the acceptance condition.

`foundation/package-lock.json` pins TypeScript `5.9.3`, Vite `8.4.2`, Vitest `5.1.2`,
`@vitest/coverage-v8` `5.1.2`, `playwright-core` `1.65.2`, `three` `0.187.0`, `@types/node`
`24.19.4`. `.npmrc` sets `save-exact=true` and `engine-strict=true`. Nothing is downloaded at
runtime: `base: './'`, no CDN, the legacy artifact is same-origin.

The repository-root `package.json` is untracked and its provenance is unresolved (see
`docs/ENVIRONMENT.md`); no verification command depends on it. Do not run the root `npm test` or
`node tools/build.js` while validating the foundation — they rewrite legacy artifacts.

## 2. Commands

| Command | What it does | Exit semantics |
| --- | --- | --- |
| `npm run dev` | Vite dev server on `127.0.0.1:5173` (`strictPort`), root `foundation/web`. `/` boots native; `/?mode=legacy` boots the compatibility shell; `/legacy/artifact.html` serves the artifact alone | non-zero if the port is taken |
| `npm run build` | production build of every `foundation/web/*.html` entry into `foundation/dist/` | non-zero on a transform/entry error |
| `npm run preview` | serves `foundation/dist` on `127.0.0.1:4173` (`strictPort`) | non-zero if the port is taken |
| `npm run typecheck` | three projects: inner (DOM-free), web (DOM), tools/tests (Node) | non-zero on any TS error |
| `npm run lint` | AST hygiene: explicit `any`, `as any`, `as unknown as X`, `@ts-ignore`, `@ts-nocheck`, `debugger` | non-zero on any violation |
| `npm run arch:check` | layer matrix, aliases, dynamic/type-only imports, barrel origins, unresolved/escaping imports, inner external imports, cycles, platform globals | `0` clean, `1` violations, `2` usage error |
| `npm run arch:report` | same check, writes `reports/phase-a/r01/architecture.json` | non-zero on violations |
| `npm test` | `test:architecture` then `test:unit` | non-zero on any failure |
| `npm run test:architecture` | negative/clean boundary fixtures, allowlist suppression and staleness, DOM-free inner typecheck fixture | non-zero on any failure |
| `npm run test:unit` | `foundation/tests/presentation` plus repository `tests/{application,data,domain}`; node environment | non-zero on any failure |
| `npm run test:parity` | native vs V2 oracle differential (C001–C037), ending inventory and route traces | non-zero on divergence |
| `npm run test:assets` | offline asset pipeline suite: manifest, license, download, GLB, normalize, optimize, credits; no network | non-zero on any failure |
| `npm run test:legacy` | R00 `node:test` suite plus the 62-check save-compatibility script | non-zero on any failure |
| `npm run test:coverage` | v8 coverage of `src/domain` + `src/application`, writes `reports/phase-a1/parity/coverage-summary.json` | non-zero on a test failure; no threshold in Vitest |
| `npm run test:e2e` | real browser run of the compatibility shell (`/?mode=legacy`) against `foundation/dist` | non-zero on a failed check or missing browser |
| `npm run test:e2e:legacy` | alias of `test:e2e` | same |
| `npm run test:e2e:native` | Playwright run of the native runtime: 11 maps, five minigames, save/import/delete/quota, locale, ending | non-zero on a failed check, missing build or missing browser |
| `npm run test:lifecycle` | focused start/return cycles, map changes and teardown counters | non-zero on a failed check |
| `npm run test:save:browser` | real `SaveStore` against isolated browser `localStorage` | non-zero on a failed check or missing browser |
| `npm run content:validate` | `node ../tools/content/validate.js`; 69 records against the pinned baseline | non-zero on a new/escalated finding |
| `npm run assets:qualification` | regenerates `reports/phase-a1/assets/qualification.json`, `asset-budget.md`, `style-review.md` | non-zero on unreadable metrics |
| `npm run verify:assets` | qualification regeneration plus manifest hashes, license gates, credits, promoted GLB validation and preview captures | non-zero on any failure |
| `npm run verify:core` | aggregate: typecheck, lint, arch:check, test, test:parity, test:legacy, content:validate, test:save:browser, test:assets, verify:assets, build | `0` only if every step passes with fresh evidence |
| `npm run verify:phase-a1` | `verify:core` plus coverage, legacy/native browser E2E and lifecycle | `0` only if every step passes, evidence is fresh, coverage meets the declared targets, asset qualification matches the manifest and clean-checkout evidence matches HEAD |
| `npm run verify:phase-a` | alias of `verify:core` (kept for `docs/ARCHITECTURE.md` references) | same |

`verify:core` is the browser-independent-of-Playwright gate: it needs Chrome/Edge only for
`test:save:browser` and `verify:assets` preview captures. `verify:phase-a1` is the Phase A.1 gate; it
also requires a built `foundation/dist` and a browser for the three browser suites. Both write
`reports/phase-a1/verification/{core,phase-a1}.{json,md}` with the commit, tree, worktree state,
environment, per-step exit code/elapsed time, evidence sha256 and freshness, gate matrix, coverage
totals and clean-checkout state. Verification never claims aesthetic approval.

`/?seed=<n>` fixes the new-game RNG seed through the existing tests-only `seed` option, so weather and
heroine schedules are reproducible; `test:e2e:native` pins `seed=15` (days 1–3 sunny). Without the
parameter the platform RNG decides, and `data/npc_schedules.json` moves heroines to their rain posts.

## 3. Legacy commands

| Command | Purpose |
| --- | --- |
| `node web/tools/build-legacy-artifact.mjs` | compose the single-file legacy artifact from `data/`, `js/`, `vendor/`, `tools/` into `foundation/web/public/legacy/artifact.html` + manifest |
| `node web/tools/build-legacy-artifact.mjs --check` | verify artifact and manifest without writing |
| `npm run serve:legacy` | read-only static server for the repository legacy HTML (`127.0.0.1:5180`) |
| `cd tools/migration && npm test` | `node --test audit-legacy.test.mjs`; needs `npm ci` in that directory |

The composed artifact is what `npm run build` copies into `dist/legacy/`. The repository-root HTML
artifacts are never read or overwritten by this tooling; their bytes are pinned in
`artifact.manifest.json` and re-checked by `test:e2e`.

## 4. TypeScript projects

| Config | Includes | `lib` / `types` |
| --- | --- | --- |
| `tsconfig.inner.json` | `src/{domain,application,data}/**/*.ts` | `ES2022` / none |
| `tsconfig.web.json` | `src/{presentation,infrastructure,bootstrap}/**/*.ts`, `foundation/src/preview/**/*.ts`, `src/main.ts`, `foundation/tests/presentation/**/*.ts` | `ES2023`, `DOM`, `DOM.Iterable` / `vite/client` |
| `tsconfig.node.json` | `foundation/tools/**` (including `tools/verify/phase-a1.ts`), `foundation/tests/architecture/**`, repository `tests/{application,data,domain,assets}`, Vite/Vitest configs | `ES2023` / `node` |

`tsconfig.base.json` enables `strict`, `noUncheckedIndexedAccess`, `useUnknownInCatchVariables`,
`exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`,
`verbatimModuleSyntax`, `isolatedModules`, `allowJs: false`, `noEmit: true`. The DOM-free project is
the compile-time half of the boundary rule; `tests/architecture` proves it fails when a domain file
touches the DOM.

## 5. Observed results (Phase A.1 snapshot)

Measured on this host after the last Phase A.1 edit:

| Step | Result |
| --- | --- |
| `npm run typecheck` | exit 0; inner, web and tools clean |
| `npm run lint` | exit 0; 69 files, no violations |
| `npm run arch:check` | exit 0; 69 files, 220 resolved imports, 0 allowlist entries |
| `npm run test:architecture` | exit 0; 1 file / 13 tests |
| `npm run test:unit` | exit 0; 26 files / 283 tests |
| `npm run test:parity` | exit 0; 24 tests (C001–C037 plus inventory/trace fixtures) |
| `npm run test:legacy` | exit 0; 12 files / 147 `node:test` cases, 62 save-compatibility checks |
| `npm run content:validate` | exit 0; 0 errors, 3 baselined warnings, 35 informational |
| `npm run test:save:browser` | exit 0; 7 tests |
| `npm run test:assets` | exit 0; 6 files / 53 tests |
| `npm run verify:assets` | PASS: 22 manifest entries, 22 promoted GLBs, 38 candidates, 88.4/300 MiB |
| `npm run test:coverage` | exit 0; 42 files, 80.92% statements, 67.55% branches, 89.27% functions, 85.71% lines |
| `npm run test:e2e:legacy` | exit 0; 20 checks, 0 page errors |
| `npm run test:e2e:native` | exit 0; 109 checks |
| `npm run test:lifecycle` | exit 0; 6 checks (10 cycles, 20 map changes) |
| `npm run build` | exit 0 |
| `npm run verify:core` | see `reports/phase-a1/verification/core.md` |
| `npm run verify:phase-a1` | see `reports/phase-a1/verification/phase-a1.md`; coverage is below the aggregate's 90%/85% targets, so the aggregate exits non-zero |

Counts are a snapshot; the commands, not these numbers, are the contract. The aggregate's coverage
targets are declared in `foundation/tools/verify/phase-a1.ts`; Vitest itself configures no threshold,
so no threshold was lowered to make a report pass.

## 6. Side effects and artifacts

- `npm run build` writes `foundation/dist/` (gitignored, `emptyOutDir: true`).
- `npm run verify:assets` rewrites `reports/phase-a1/assets/qualification.json`,
  `asset-budget.md`, `style-review.md` and preview captures; content is deterministic apart from
  `generatedAt`.
- `npm run test:coverage` rewrites `reports/phase-a1/parity/coverage-summary.json` and
  `reports/phase-a1/parity/coverage/`.
- `npm run test:e2e:legacy` writes `reports/phase-a1/browser/legacy-e2e.json`.
- `npm run test:e2e:native` writes `reports/phase-a1/browser/native-e2e.json`, the map screenshots
  under `reports/phase-a1/browser/screenshots/` and the title/exploration/minigame/ending PNGs.
- `npm run test:lifecycle` writes `reports/phase-a1/browser/lifecycle.json`.
- `npm run test:parity` rewrites `reports/phase-a1/parity/{ending-inventory,case-matrix,route-index}.json`
  and `route-traces/`.
- `npm run content:validate` rewrites `reports/phase-a/r00/content-validation.{json,md}`.
- `npm run verify:core` / `verify:phase-a1` write `reports/phase-a1/verification/`.
- `node web/tools/build-legacy-artifact.mjs` rewrites the composed artifact; use `--check` in a
  verification pass when you do not intend to regenerate it.

## 7. Boundaries of the asset gate

- The asset tests are offline; `assets:fetch` is the only network command and is in no verification
  sequence. No test downloads a model.
- The preview harness is an isolated Vite entry (`web/assets/preview.html`), not imported by the
  gameplay shell. It bundles Three.js 0.187 plus GLTFLoader/MeshoptDecoder locally; no CDN.
- `verify:assets` checks promoted GLBs, hashes, licenses and the served model whitelist. It does not
  validate aesthetic quality; that remains human review. All 22 assets stay `NEEDS_REVIEW`.
- Coverage percentages are measured; no GPU/FPS claim is made from SwiftShader preview captures.

## 8. Failure rules

A verification claim requires the command and its exit code. `npm test` fails if the negative
boundary fixture stops failing, if the DOM-free fixture starts compiling, or if an allowlist entry
matches nothing. The aggregate fails on a step failure, missing or stale declared evidence, coverage
below the declared targets, asset qualification out of sync with `art/manifests/assets.json`, a
failing or missing clean-checkout record, or blocked dependents. Do not "fix" a red gate by widening
the allowlist, lowering `strict`, lowering a coverage target or regenerating evidence with a
different command; change the design or record the deviation in `reports/phase-a1/final.md`.
