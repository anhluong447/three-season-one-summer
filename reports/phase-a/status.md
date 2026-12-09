# Phase A final handoff — R03 asset pipeline

**Status: `CORE_READY / ASSET_PIPELINE_READY / VISUAL_REVIEW_PENDING`.** R00–R03 are executed and
evidenced on this host; full Phase A sign-off is **not** claimed because aesthetic approval and the
production cutover are owner decisions. The legacy shell is still the only page that writes game
state. R03 delivered a lawful, reproducible GLB pipeline and a modern Three.js preview harness, not
final town art.

- Milestone: **R03 — CLI Asset R&D & Production Pipeline** (R03.01–R03.09) + Phase A handoff
- Verified at: `2026-12-09T06:11:53.151Z` (commands below re-run after the last edit)
- Baseline/current revision: `b449855c191d1ac860d5cccf984cb38e6ec15dba` (HEAD unchanged)
- Environment: Windows 10.0.26300 x64, Node `24.22.1` in npm scripts (`24.14.1` in Git Bash),
  npm `11.11.0`, `@three-seasons/foundation@0.1.0`
- Working tree: every R02/R03 file is uncommitted, including this report. No checkpoint commit was
  made because the worktree also holds unrelated owner artifacts.

## 1. Delivered surface

| Task | Deliverable |
| --- | --- |
| R03.01 | `docs/art/{ART_BIBLE,STYLE_GUIDE,REFERENCE_REGISTER,MATERIAL_PROFILES,ASSET_REQUIREMENTS}.md` |
| R03.02 | `art/manifests/candidates.json` — 38 researched candidates, 22 accepted, 16 explicitly rejected/blocked |
| R03.03 | `art/manifests/{assets,licenses}.json`, `docs/CREDITS.md`; CC0/CC-BY gate, per-file and bundle SHA-256 |
| R03.04 | `foundation/tools/assets/{cli,fetch,gltf,pipeline,store,report,preview,server,model,core}.ts`; root `assets:*` scripts |
| R03.05 | `art/manifests/schema/{assets,licenses,candidates,scene}.schema.json` + semantic validators and license gate |
| R03.06 | Ground-center wrapper normalization; dedup/prune/keep-attributes/WebP/meshopt/quantize; atomic promotion |
| R03.07 | `foundation/web/assets/preview.html` + `foundation/src/preview/main.ts`; Playwright Edge capture |
| R03.08 | `art/scene-definitions/{interior,town-street}-material-study.json`; blockouts declared, not hidden |
| R03.09 | `tests/assets/*` (6 files / 53 tests), offline fixtures; `reports/phase-a/r03/*` |

## 2. Assets

- 22 accepted assets: 19 Poly Haven CC0 props/kits, 3 Khronos sample GLBs (2 × CC BY 4.0, 1 × CC0).
- Source download total **88.4 MiB / 300 MiB**; runtime GLBs **33.7 MiB**; measured **1,180,245
  triangles** total.
- Every runtime GLB is meshopt+quantized with WebP base color; `normalTexture` slots are excluded
  from WebP conversion to protect detail.
- Kits exceed per-prop triangle guidance and are reported as exceptions: pole 200,610, cooler
  208,679, tree 150,124, hydrant 86,316, fence 89,232 triangles. No blind decimation was applied.
- Rejected for cause, not convenience: Virtual City (`LicenseRef-3DRT-Testing`, fee/test-only),
  Kenney/Quaternius/itch.io deliveries (no verified direct URL, 403 or session-gated), fir tree
  (464.78 MiB alone), Sketchfab/Poly Pizza (account/token), Sponza/Glam Sofa (style), mixed
  OpenGameArt licenses.
- **No Japanese architecture was acquired.** The candidates that could fill it (Ugokiya, DPC Labs,
  HanX) need itch.io sessions and unverified redistribution terms. The town study therefore uses
  three declared blockout building masses. This is the main Phase B asset gap.

## 3. Preview evidence (actual, not mocked)

- Backend: Edge `160.0.4443.8`, headless Playwright, WebGL 2.0 via ANGLE/SwiftShader
  (`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))`). This is software rendering, not a
  GPU performance measurement.
- 22 assets captured at 960×720 from a fixed three-quarter camera plus both coherence scenes
  (wide, three-quarter, detail, summer-afternoon) = **30 PNGs**, **6 contact sheets**, **0 blank**
  frames. Pixel stability is measured per capture (`stdev` in metadata); no cross-host pixel
  threshold is used as an aesthetic score. Each capture records `renderer.info` counters (bed:
  11 draw calls, 6 textures, 100,066 rendered triangles across shadow + main pass; worst capture
  545 draw calls from the pole kit).
- A repeated capture of `coastal.pier.001` under the same camera/light is byte-identical at the pixel
  level (mean absolute difference 0, max 0): the harness is deterministic on this host, not a
  randomly timed frame. `assets:verify` fails if the repeat diff exceeds 2.
- `prop.bed.001` has source-vs-optimized captures at identical framing: 4.04 MB → 1.27 MB with the
  same silhouette and texture read at study distance.
- The harness awaits GLB load, texture decode, `compileAsync`, and rendered frames, then exposes
  `window.__ASSET_PREVIEW_STATUS__`. A timeout or page error is a `BLOCKED` run, never a pass.
- Aesthetic state remains `needs-human-review` on every asset. I can see the captures, but owner
  sign-off is a product decision and is not recorded as approval.

## 4. Recorded verification

Run from `foundation/` unless stated otherwise. All commands below were run after the last edit.

| # | Command | Exit | Result |
| --- | --- | --- | --- |
| 1 | `npm run typecheck` | 0 | inner, web (incl. preview), tools/tests clean |
| 2 | `npm run lint` | 0 | 54 source files, 0 violations |
| 3 | `npm run arch:check` | 0 | 54 files, 150 imports, 0 allowlist, 0 violations |
| 4 | `npm test` | 0 | architecture 12 tests; unit 20 files / 196 tests |
| 5 | `npm run test:parity` | 0 | 2 files / 23 tests; 10/10 scenarios |
| 6 | `npm run test:assets` | 0 | 6 files / 53 tests, no network |
| 7 | `npm run build` | 0 | shell + `dist/assets/preview.html` + legacy artifact |
| 8 | `npm run test:legacy` | 0 | 12 files / 147 cases; 62 save-compatibility checks |
| 9 | `npm run content:validate` | 0 | 0 errors, 3 baselined warnings, 35 info, 0 new |
| 10 | `npm run assets:verify` | 0 | 22 manifests, 2 scenes, 88.4 MiB budget, credits reproducible, 22 GLBs re-read |
| 11 | `npm run verify:phase-a` | 0 | sequence 1→10 after the last edit |

Asset tests cover manifest schema/IDs/path traversal, license gates (unknown/prohibited/missing
attribution), bounded retries and 404 behaviour, size/magic/budget rejection, GLB truncation/magic,
normalize pivot/scale/wrapper, optimize extensions and reload, credits determinism, and temp-root
hash tampering. `verify:phase-a` excludes `test:e2e` and the Playwright preview capture by design:
both need a host browser. They were run separately, with evidence below.

## 5. Gate status

| Gate | Status | Evidence |
| --- | --- | --- |
| G-A0 Source preservation | PASS (prior) | R00 manifest/hashes; untouched artifact |
| G-A1 Architecture | PASS | `arch:check` + negative tests |
| G-A2 Content | PASS | `content:validate` 0 new/escalated |
| G-A3 Gameplay | PASS | parity 10/10, 23 tests |
| G-A4 Save | PASS | 62 save-compatibility checks |
| G-A5 UI/runtime | PARTIAL | R01 shell/e2e evidence; R03 preview separate; no native cutover |
| G-A6 Asset provenance | PASS | license audit, bundle/runtime hashes, rejected list |
| G-A7 Asset runtime | PASS | 22 promoted GLBs Khronos-validated and loaded in WebGL |
| G-A8 Art coherence | **NEEDS_REVIEW** | contact sheets + 2 scene studies; owner/vision approval pending |
| G-A9 Build | PASS | local static build, no CDN, local decoders |
| G-A10 Handoff | PASS | this report, docs, manifests, gaps, rollback |

## 6. What works now / what still runs legacy

- **New and authoritative:** asset CLI, manifest/license validation, optimization, preview harness,
  scene studies, credits generation, Phase A verification command.
- **New engine, not composed:** `EngineRuntime` and the MVI facade (R02) remain unit-tested but no
  page dispatches native commands. `createShell` still composes `LegacyRuntimeBridge`; the iframe is
  the only production writer.
- **Legacy:** all rendering, input, dialogue UI, minigames and browser saves. The legacy artifact is
  unchanged.
- **Not run in this milestone:** browser `test:e2e` was not re-run; no coverage provider is
  installed, so no coverage percentage is claimed. Resource lifecycle is observed as one page
  navigation per capture with fresh WebGL contexts and `renderer.info` counters; there is no heap
  or LeakDetector test, so no leak-free claim beyond that observation.

## 7. Reproduction from a clean checkout

```sh
cd foundation
npm ci
npm run verify:phase-a          # core + assets gate
npm run assets:preview -- --all --contact-sheet
npm run assets:report
npm run assets:verify
```

No asset download is needed for verification: sources and promoted variants are present in the
worktree. Re-acquiring from scratch is explicit and bounded:

```sh
cd ..
npm run assets:fetch            # accepted candidates only, HTTPS allowlist, 300 MiB budget
npm run assets:inspect -- --all
npm run assets:validate -- --all
npm run assets:normalize -- --all
npm run assets:optimize -- --all
```

Preview needs Microsoft Edge (Playwright channel `msedge`) and WebGL; on a host without them the
command writes `BLOCKED` and no images.

## 8. Evidence paths

- `reports/phase-a/r03/asset-catalogue.md`, `asset-metrics.json`, `license-audit.md`,
  `rejected-assets.md`, `phase-b-asset-gaps.md`, `processing-log.jsonl`, `preview-run.json`
- `reports/phase-a/r03/previews/<assetId>/`, `contact-sheets/`, `coherence-scenes/`
- `art/manifests/`, `art/scene-definitions/`, `art/source/`, `art/quarantine/`
- `docs/art/`, `docs/CREDITS.md`
- Prior milestones: `reports/phase-a/r00/`, `r01/`, `r02/`

## 9. Known issues and risks

1. **No Japanese architecture / vending machine / bicycle / parasol / rigged character test.** Town
   buildings are blockouts; specialty map props are a Phase B acquisition task.
2. **Visual coherence is unverified by a human.** Mixed Poly Haven realism and Khronos sample assets
   may read as two families; tinting and scale review must precede mass production.
3. **Software WebGL only.** Captures prove load/format, not GPU performance or frame rate. No
   hardware benchmark exists; triangle counts are not performance claims.
4. **Heavy kits.** Pole, cooler, tree, hydrant and fence exceed prop guidance; Phase B needs measured
   LOD work, not silent simplification.
5. **Uncommitted tree.** R02/R03 files and ~94 MB of sources are not committed. A checkpoint commit
   needs owner authorization because the worktree also contains unrelated artifacts.
6. **Parity pins.** The differential suite pins the existing content bundle; content edits must
   regenerate expectations, not re-pin them.
7. **Three.js preview chunk is 662 kB minified** because the harness bundles Three plus loaders. It
   is an isolated R&D entry, not part of the gameplay shell; code splitting is a Phase B concern.

## 10. Phase B handoff contract

- `GameSession`/command dispatcher + read-only snapshot and ordered settlement events (R02, unchanged).
- `ContentCatalog` with map IDs, anchors, spawn points, transitions, hotspots, schedules, localization.
- `GridToWorld` mapping and collision contract; renderer reads state, never writes it.
- `AssetRegistry`/`AssetDescriptor` backed by `art/manifests/assets.json` v1; IDs, runtime paths,
  hashes, units meters, ground-center pivots, shadow flags and required extensions.
- Approved prototype GLBs under `foundation/web/public/assets/models/`; source bundles stay out of
  the served tree; `docs/CREDITS.md` is the attribution list.
- `SceneDefinition` v1 schema and the two material studies; real-map gaps are explicit in
  `phase-b-asset-gaps.md`.
- Material profiles and the modern Three.js loader/decoder setup (`EXT_meshopt_compression`,
  `EXT_texture_webp`, `KHR_mesh_quantization`, material extensions actually used).
- Renderer constraints: modern Three.js only, no r128 proof, separate WebGL canvas, no CDN, native
  resolution target; no production renderer implemented here.
- Aesthetic sign-off is still required before mass environment production. Technical R&D on these
  lawful test assets may proceed.

## 11. Rollback

- Asset pipeline is additive: remove `foundation/tools/assets/`, `tests/assets/`, `art/`,
  `docs/art/`, `foundation/src/preview/`, `foundation/web/assets/preview.html`,
  `foundation/web/public/assets/`, `reports/phase-a/r03/`, `docs/CREDITS.md`, and the root
  `assets:*` scripts to return to the R02 tree.
- R02 and R00/R01 remain untouched by R03. The legacy artifact and its manifest are byte-identical.
