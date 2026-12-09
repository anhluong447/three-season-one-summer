# Build and Test — R01–R03 commands, evidence and failure rules

Status: Phase A handoff (R03). Every command below exists in `foundation/package.json` and exits non-zero on failure.
Nothing here is a wrapper that swallows an error. Run all of them from `foundation/` unless a command
shows `node ../…`.

## 1. Prerequisites

| Item | Requirement | Verified on this host |
| --- | --- | --- |
| Node | `>=22.12.0` (declared in `foundation/package.json`) | `24.22.1` under npm; `24.14.1` in Git Bash |
| npm | ships with Node; lockfile format 3 | `11.11.0` |
| OS | any; scripts use `node:` APIs only | Windows 10.0.26300 x64 |
| Browser (e2e only) | Chrome or Edge; optional `TS_BROWSER_EXE` override | Chrome for Testing from the puppeteer cache |

Install once: `cd foundation && npm ci`. `package-lock.json` is present in `foundation/` and pins TypeScript
`5.9.3`, Vite `8.4.2`, Vitest `5.1.2`, `@types/node` `24.19.4`. `.npmrc` sets `save-exact=true` and
`engine-strict=true`. Nothing is downloaded at runtime: `base: './'`, no CDN, the legacy artifact is
same-origin.

## 2. Commands

| Command | What it does | Exit semantics |
| --- | --- | --- |
| `npm run dev` | Vite dev server on `127.0.0.1:5173` (`strictPort`), root `foundation/web`. `/` boots the native runtime; `/?mode=legacy` boots the compatibility shell; `/legacy/artifact.html` is the legacy artifact on its own route | Vite exits non-zero if the port is taken |
| `npm run build` | production build of every top-level `foundation/web/*.html` (plus `web/assets/*.html`) entry into `foundation/dist/`; refuses to run when `web/index.html` is missing | non-zero on a transform/entry error |
| `npm run preview` | serves `foundation/dist` on `127.0.0.1:4173` (`strictPort`) | non-zero if the port is taken |
| `npm run typecheck` | three projects: inner (DOM-free), web (DOM), tools/tests (Node); see §4 | non-zero on any TS error |
| `npm run lint` | AST hygiene: explicit `any`, `as any`, `as unknown as X`, `@ts-ignore`, `@ts-nocheck`, `debugger` | non-zero on any violation |
| `npm run arch:check` | layer matrix, aliases, dynamic/type-only imports, barrel origins, unresolved/escaping imports, inner external imports, cycles, platform globals; `0` clean, `1` violations, `2` usage error | non-zero on violations |
| `npm run arch:report` | same check, writes `reports/phase-a/r01/architecture.json` | non-zero on violations |
| `npm test` | `test:architecture` then `test:unit`; 12 + 196 tests | non-zero on any failure |
| `npm run test:architecture` | negative/clean boundary fixtures, allowlist suppression and staleness, DOM-free inner typecheck and its negative fixture | non-zero on any failure |
| `npm run test:unit` | `foundation/tests/presentation` plus repository `tests/{application,data,domain}`; node environment, no browser | non-zero on any failure |
| `npm run test:assets` | offline asset pipeline suite (`tests/assets`, 6 files / 53 tests): manifest, license, download, GLB, normalize, optimize, credits; no network | non-zero on any failure |
| `npm run test:legacy` | the R00 `node:test` suite (12 files) plus the save-compatibility script (62 checks) | non-zero on any failure |
| `npm run test:e2e` | real Chrome run of the compatibility shell (route `/?mode=legacy`) against `foundation/dist`; needs a prior `npm run build` | non-zero on any failed check or missing browser |
| `npm run test:e2e:native` | Playwright run of the native runtime against `foundation/dist`: real typing/clicks/held keys, writer and listener counters, save namespace, teardown; needs a prior `npm run build` | non-zero on any failed check, missing build or missing browser |
| `npm run assets:verify` | manifest hashes/paths, license gates, scene refs, 300 MiB budget, credits reproducibility, public-model whitelist, Khronos re-validation of promoted GLBs | non-zero on any failure |
| `npm run content:validate` | `node ../tools/content/validate.js`; 69 data records against the pinned baseline | non-zero on a new/escalated finding or integrity failure |
| `npm run verify:phase-a` | `typecheck && lint && arch:check && test && test:parity && test:assets && build && test:legacy && content:validate && assets:verify` | first failing step's non-zero exit |
| `npm run test:save:browser` | real `SaveStore` against isolated browser `localStorage`; requires installed Edge or `TS_BROWSER_EXE` | non-zero on a failed check or missing browser |

`verify:phase-a` deliberately excludes `test:e2e` and Playwright preview capture: the browser is a
host capability, not a source dependency, so a machine without a browser can still prove the
foundation and the asset pipeline. Run `test:e2e` / `npm run assets:preview -- --all` separately
when a browser exists. That is the "E2E separate when browser unavailable" rule of R01.04.

## 3. Legacy commands

| Command | Purpose |
| --- | --- |
| `node web/tools/build-legacy-artifact.mjs` | compose the playable single-file legacy build from `data/`, `js/`, `vendor/`, `tools/header.html`, `tools/footer.html`, `tools/modules.json` into `foundation/web/public/legacy/artifact.html` + `artifact.manifest.json` |
| `node web/tools/build-legacy-artifact.mjs --check` | verify the existing artifact and manifest without writing |
| `npm run serve:legacy` | read-only static server for the repository's own legacy HTML (default `127.0.0.1:5180`), no writes, no directory listing |

The composed artifact is what `npm run build` copies into `dist/legacy/`. The repository-root
`index.html` and the named HTML artifacts are never read or overwritten by this tooling. The artifact
bytes are pinned in `artifact.manifest.json` and re-checked by `test:e2e`.

## 4. TypeScript projects

| Config | Includes | `lib` / `types` |
| --- | --- | --- |
| `tsconfig.inner.json` | `src/{domain,application,data}/**/*.ts` | `ES2022` / none |
| `tsconfig.web.json` | `src/{presentation,infrastructure,bootstrap}/**/*.ts`, `foundation/src/preview/**/*.ts`, `src/main.ts`, `foundation/tests/presentation/**/*.ts` | `ES2023`, `DOM`, `DOM.Iterable` / `vite/client` |
| `tsconfig.node.json` | `foundation/tools/**`, `foundation/tests/architecture/**`, repository `tests/{application,data,domain,assets}`, Vite/Vitest configs | `ES2023` / `node` |

`tsconfig.base.json` turns on `strict`, `noUncheckedIndexedAccess`, `useUnknownInCatchVariables`,
`exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`,
`verbatimModuleSyntax`, `isolatedModules`, `allowJs: false`, `noEmit: true`. The DOM-free project is
the compile-time half of the boundary rule; `tests/architecture` proves it fails when a domain file
touches the DOM.

## 5. Observed results

R01 snapshot (historical):

| Step | Result |
| --- | --- |
| `npm run typecheck` | exit 0; inner, web and tools projects clean |
| `npm run lint` | exit 0; 17 source files, no violations |
| `npm run arch:check` | exit 0; 17 files, 29 resolved imports, 0 allowlist entries |
| `npm test` | exit 0; 1 architecture file / 12 tests, 7 unit files / 121 tests |
| `npm run build` | exit 0; 17 modules, `dist/index.html`, `main-*.js` 26.05 kB, `main-*.css` 4.89 kB, legacy artifact copied |
| `npm run test:legacy` | exit 0; 12 files / 146 `node:test` cases, plus 62 save-compatibility checks |
| `npm run content:validate` | exit 0; 0 errors, 3 baselined warnings, 35 informational, 0 new, 0 escalated |
| `npm run test:e2e` | exit 0; real Chrome, 20 checks, 0 page errors (evidence in `reports/phase-a/r01/bridge/`) |

R03 final run: `verify:phase-a` exit 0 (12 + 196 unit, 23 parity, 53 asset tests, 147 legacy
cases, 62 save checks, 0 content findings); `assets:preview --all --contact-sheet` captured 30
PNGs / 6 contact sheets on Edge `160.0.4443.8` with SwiftShader, 0 blank. Counts are a snapshot;
the commands, not these numbers, are the contract.

## 6. Side effects and artifacts

- `npm run build` writes `foundation/dist/` (gitignored, `emptyOutDir: true`).
- `npm run test:e2e` writes `reports/phase-a/r01/bridge/browser-shell.json`,
  `browser-shell.md` and a screenshot.
- `npm run test:e2e:native` writes `reports/phase-a1/browser/native-e2e.json` plus
  `native-title.png` and `native-exploration.png`.
- `npm run content:validate` rewrites `reports/phase-a/r00/content-validation.{json,md}`.
- `npm run arch:report` writes `reports/phase-a/r01/architecture.json`.
- `node web/tools/build-legacy-artifact.mjs` rewrites the composed artifact; use `--check` in a
  verification pass when you do not intend to regenerate it.

Do **not** run the repository-root `npm test` (`tests/run_all.js` rewrites `docs/BALANCE.md`) or
`node tools/build.js` (it overwrites the untracked root HTML artifacts) while validating R01. The
foundation commands above are the gate; the root scripts are legacy tooling with unresolved
provenance (see `reports/phase-a/status.md`).

## 7. Boundaries of the R03 asset gate

- The asset tests are offline; `assets:fetch` is the only network command and is not part of any
  verification sequence. No test downloads a model.
- The preview harness is an isolated Vite entry (`web/assets/preview.html`) and is not imported by
  the gameplay shell. It bundles modern Three.js plus GLTFLoader/MeshoptDecoder locally; no CDN.
- `assets:verify` checks promoted GLBs and the served model whitelist. It does not validate aesthetic
  quality; that remains human review.
- Coverage percentages are not measured (no provider installed), and no GPU/FPS claim is made from
  SwiftShader captures.

## 8. Failure rules

A verification claim requires the command and its exit code. `npm test` fails if the negative
boundary fixture stops failing, if the DOM-free fixture starts compiling, or if an allowlist entry
matches nothing. Do not "fix" a red gate by widening the allowlist or by lowering `strict`; change the
design or add the documented ADR.
