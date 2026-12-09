# Phase B handoff — contracts, evidence and open gaps

Status: Phase A.1 handoff (`renaissance/phase-a1`, local only). Phase B builds the renderer and the
R04–R07 vertical slices on the contracts below. The gameplay engine is authoritative; Phase B may
replace presentation, never rules, content identifiers or saved state.

Machine summary: `reports/phase-a1/final.json`. Verification: `reports/phase-a1/verification/`.
Per-gate status: `reports/phase-a1/final.md`.

## 1. Entry points and composition

| Surface | Module | Notes |
| --- | --- | --- |
| Browser entry | `src/main.ts` | native by default; `?mode=legacy` lazily loads the compatibility shell; boot failure renders an error, never falls back |
| Native composition root | `src/bootstrap/createNativeGame.ts` | the only place that constructs content, platform, runtime, session, store, view, input, lifecycle |
| Legacy composition root | `src/bootstrap/createShell.ts` | iframe host → legacy bridge → session → MVI shell |
| Native presentation | `src/presentation/native/*` | MVI store/view/controller, input, movement loop, lifecycle, photo capture, settings, diagnostics counters |
| Headless runtime | `src/application/game/headlessGame.ts`, `engineRuntime.ts` | no DOM; used by parity and route traces |

Composition rules enforced by `npm run arch:check` and negative fixtures: presentation never imports
the engine, save store or legacy bridge; `domain`/`application` never touch DOM, storage, timers,
`Math.random`, `Date.now`, or Node APIs.

## 2. Gameplay contracts Phase B must consume, not reimplement

### Session and commands — `src/application/session/createGame.ts`, `src/domain/session/contracts.ts`

```ts
interface GameSession {
  readonly sessionId: string;
  dispatch(command: GameCommand): CommandResult;
  getSnapshot(): GameSnapshot | null;      // GameStateData + sessionId + revision + phase
  projection(): RuntimeProjection | null;  // dialogue/world/minigame/menus transient view
  saveList(): readonly SaveListEntry[];
  latestSave(): SaveListEntry | null;
  subscribe(listener: SessionListener): () => void;
  diagnostics(): readonly SessionDiagnostic[];
  dispose(): void;
}
```

`GameCommand` is a closed union (`start`, `load`, `continueGame`, `returnToTitle`,
`advanceDialogue`, `choose`, `move`, `interact`, `talk`, `gift`, `outing`, `event`, `activity`,
`shop`, `sleep`, `save`, `deleteSave`, `importSave`, `exportSave`, `minigameInput`, `photo`,
`settings`, `openMenu`, `closeMenu`, …). `GameSnapshot` is deep-readonly; `RuntimeProjection`
exposes the world grid, focus, actors, collectibles, dialogue, minigame, menus and ending state.

### Runtime port — `src/application/ports/runtime.ts`

`LegacyRuntime` is the injectable boundary: `execute`, snapshot, projection, save list/load/save/
delete, event subscription, listener attach/detach. `EngineRuntime` implements it natively; the
legacy bridge also implements it. One runtime belongs to one session.

### Content — `src/data/content/catalog.ts`, `src/data/content/mapCatalog.ts`

`ContentCatalog` is an immutable projection of bundled V2 data (`data/`, loaded through
`src/infrastructure/browser/contentFiles.ts` in the browser and directly in Node tests):
localized strings (en/vi), characters, events, schedules, endings, maps, hotspots, transitions,
anchors, spawn points and derived static collision. Identifiers are returned verbatim; nothing is
renamed or regenerated. Map queries are in `mapCatalog.ts`; spawn/region resolution in
`src/domain/world/mapSpatial.ts`.

### Grid → world — `src/domain/world/coordinates.ts`

The single mapping Phase B renders against:

- cell `(x, y)` covers `[x, x+1) × [y, y+1)`; canonical world point is the tile center `(x+0.5, 0, y+0.5)`;
- `+X` east, `+Z` south, `+Y` up, one world unit = one tile;
- facing `0` points north (`-Z`), yaw increases clockwise;
- `metersPerTile` rescales presentation only and never rewrites saved grid integers;
- walkability comes from authored `solid` tiles/decor, never from mesh presence.

### Save — `src/domain/save/*`, `src/application/save/saveStore.ts`

Legacy V2 envelope (`meta` + `state` + `flowLocation: null`), verbatim V1 promotion
(`migrate.ts`), bounded `decodeEnvelope` (size/depth/test limits, ordered reasons), native namespace
`threeSeasons.renaissance.save.<slot>`, read-only legacy fallback `threeSeasons.save.<slot>`,
tombstone deletion that never removes legacy bytes. Contract detail: `docs/SAVE_MIGRATION.md`,
`docs/SAVE_COMPATIBILITY.md`.

### Character visuals — not implemented

`CharacterVisualAdapter` is a documented concept only. Today heroines and villagers are DOM
sprites/labels inside the grid view (`src/presentation/native/nativeView.ts`). There is no GLB,
billboard or VRM character in the runtime, and no Three.js scene in the game entry. Phase B owns the
first adapter and must keep the session contract unchanged.

## 3. Assets

| Item | Path |
| --- | --- |
| Manifest (22 entries, hashes, budgets) | `art/manifests/assets.json` |
| Scene/material studies | `art/scene-definitions/*.json` (2 studies) |
| Pipeline source | `foundation/tools/assets/*` (fetch, validate, normalize, optimize, preview, report, verify) |
| Preview entry | `foundation/web/assets/preview.html` (Three.js 0.187 pinned, local decoders, no CDN) |
| Qualification audit | `reports/phase-a1/assets/qualification.json` |
| Budget + Phase B envelopes per map | `reports/phase-a1/assets/asset-budget.md` |
| Style review (aesthetic) | `reports/phase-a1/assets/style-review.md` |
| 11-map gap plan | `reports/phase-a1/assets/phase-b-gaps.md` |
| License re-verification | `reports/phase-a1/assets/license-reverification.md` |

Measured state: 22 kits — 4 `BENCHMARK_FIXTURE` (>100k triangles or >3 MiB runtime), 16
`STYLIZATION_REQUIRED` (unit conversion, >2 materials, transmission or texture transform), 2
`NEEDS_REVIEW`. Every asset keeps `aestheticApproval: NEEDS_REVIEW`; no art is approved. Source
payload 88.4 MiB against a 300 MiB budget. `npm run verify:assets` regenerates the qualification
report, re-verifies manifest hashes, license gates, credits reproducibility, promoted GLB validation
and preview captures.

## 4. Parity gate

`npm run test:parity` (24 tests) compares native and the V2 oracle: state and RNG at checkpoints,
`C001–C037` differential cases, the condition grammar and all 21 observed effect opcodes. Route
evidence lives in `reports/phase-a1/parity/`: eight 30-day traces, `ending-inventory.json` (15
authored endings, catalog order, fallback, three priority-tie groups), `case-matrix.json` (all 11
maps, five minigames).

Policy: every later graphics task keeps `test:parity`, `verify:core` and the browser suites green.
A renderer that changes observable state or RNG order is a regression, not a visual refactor.

## 5. Renderer constraints for R04/R05

- Modern Three.js only (pinned `0.187.0`), separate WebGL canvas; no old Canvas 2D downsample path.
- Renderer reads the snapshot and world adapter; it never mutates state and never defines collision.
- No CDN at runtime: static Vite build with `base: './'`, decoders bundled locally.
- Grid stays authoritative: the camera consumes `GridToWorld`, map camera poses never become save data.
- Phase A measured no GPU/FPS; SwiftShader preview captures prove decoder compatibility only.
- Mass environment production waits for vertical-slice art approval; technical R&D on lawful test
  assets may proceed now.

## 6. Known gaps carried into Phase B

- No audio engine, no 3D renderer, no character adapter; the world is a DOM grid.
- 10 of 15 endings are reachable only through crafted fixture conditions; `ending_lost_mira` has an
  explicit fixture trace. No natural 30-day route reached the rival `lost_*` endings.
- Piano is entered from a V1 fixture save with the authored `rin_e1` event recorded; minigame input
  and settlement are real UI, the route precondition is not natural.
- One adverse route (neglect) reached `ending_lonely`; other adverse paths are fixture-driven.
- Save safety is proven in-memory and in isolated browser `localStorage`; production UI quota/denied
  paths are partially covered (`A1-SAVE-01` PARTIAL).
- Coverage of `src/domain` + `src/application` is 80.92% statements / 67.55% branches, below the
  targets the aggregate declares (90% / 85%). No threshold was lowered to hide this.
- Assets: no aesthetic signoff, 16 kits need stylization and 4 are benchmark fixtures
  (`A1-QUAL-01` OPEN).

## 7. Verification you can reproduce

```bash
cd foundation
npm ci
npm run verify:core        # engineering gate: no coverage, no Playwright E2E
npm run verify:phase-a1    # adds coverage, legacy/native browser E2E, lifecycle
```

Evidence is written to `reports/phase-a1/verification/`. `verify:phase-a1` exit status is the gate:
a step failure, stale evidence, coverage below target, asset-qualification drift or a clean-checkout
mismatch all exit non-zero. Aesthetic approval is never produced mechanically.
