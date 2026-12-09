# Wave 2 checkpoint — native composition root, single writer, thin playable slice

Status: **Gate A1-2 PASS** for the thin slice. Waves 0–1 gates remain as recorded. Commit: local
`a1-native-slice` on `renaissance/phase-a1` (not pushed, not merged). Wave 3 (`A.1.03`) not started.

## What changed

`src/main.ts` now boots the native runtime by default. The legacy compatibility shell is an explicit,
mode-gated route (`?mode=legacy`) loaded through a dynamic import, so the native entry does not fetch
or parse the bridge chunk; `/legacy/artifact.html` stays a separate same-origin page. A native boot
failure renders a fatal card (message + explicit link to `?mode=legacy`); there is no silent fallback.

`src/bootstrap/createNativeGame.ts` is the composition root:

- `readContentFiles()` (`src/infrastructure/browser/contentFiles.ts`) bundles the 69 V2 records with
  `import.meta.glob`; `loadContent` still validates them. No runtime fetch, no network dependency.
- `createBrowserPlatform` injects the clock, RNG and a `StoragePort` over `localStorage`.
- `EngineRuntime` is the only writer; `createGame` wraps it as the session; `autosave` is bound to
  `EngineRuntime.autosaveSlot()` (new method) so the day-boundary save uses the same `save` command.
- Native presentation (`src/presentation/native/`): `nativeModel` (immutable view model),
  `nativeController` (intents → session commands, owns the single movement frame loop),
  `nativeView` (DOM adapter), `nativeInput` (2 window key listeners), `lifecycle`
  (pagehide/visibilitychange/blur/pointerlockchange), `diagnostics` counters.

The slice is playable end to end with real input: title → name + Start → authored 4-line intro
(Enter) → Home exploration (arrow/WASD movement on authored map rows) → manual save to slot 1 or 3 →
reload → Continue restores the playthrough. The map/player are a lightweight DOM adapter
(`foundation/web/styles/native.css`), not a renderer rewrite, per the slice's trade-off rule.

## Write-path enforcement (A.1.02.02)

- `foundation/tools/architecture/rules.json` gains `forbiddenImports`, enforced by
  `check.mjs` on value, type-only, dynamic and re-export edges:
  `PRESENTATION_ENGINE_IMPORT` (presentation → `application/game/**`),
  `PRESENTATION_SAVE_IMPORT` (presentation → `application/save/**`),
  `PRESENTATION_LEGACY_IMPORT` (`presentation/native/**` → `presentation/legacy/**`).
  Direct storage was already blocked by the layer matrix (`LAYER_IMPORT`).
- `foundation/tests/fixtures/negative-native/` covers alias value import, type-only import, dynamic
  import, re-export, save store, legacy bridge and storage adapter; `boundaries.test.ts` asserts the
  exact rule counts and each engine-internal import kind.
- `src/presentation/legacy/uiBridge.ts` dropped its `SaveListEntry` import (the rule fired on it,
  type-only). It now derives the query type from `GameSession['saveList']`; no behaviour change.
- Single writer / scheduler / RAF / listeners / save path are countable at runtime:
  `sessions`, `saveWriters`, `inputListeners`, `lifecycleListeners`, `viewListeners`,
  `viewSubscriptions`, `animationFrames` (0 or 1), `timers`. `window.__TS_NATIVE__.report()` exposes
  the label, last published revision, disposed flag and counters. Counters are read by the E2E only;
  no production branch depends on them.
- `dispose()` is idempotent and leaves zero listeners, timers, frames, subscriptions, save writers
  and sessions. Movement frames read the snapshot only; projection cloning and save-slot decoding
  happen per intent, not per frame.

## Evidence

`foundation/dist` production build served on 127.0.0.1; real Playwright input (no hook dispatch).
`reports/phase-a1/browser/native-e2e.json`, `native-title.png`, `native-exploration.png`.

| check | result |
| --- | --- |
| native runtime identity (`report().runtime`) | PASS |
| no legacy global (`window.TS`), iframe or artifact link | PASS |
| start from typed name + click reaches authored intro | PASS |
| Enter advances the intro into Home exploration | PASS |
| Home renders authored map rows with a player marker | PASS |
| held ArrowRight moves the player and advances the session revision (map stays `home`) | PASS |
| blur releases held movement and stops the frame loop | PASS |
| save writes `threeSeasons.renaissance.save.1` only; no `threeSeasons.save.*` write | PASS |
| every storage write came from the native save path | PASS |
| save meta (`name`, `day`) came from the native snapshot | PASS |
| live counters: 1 session, 1 save writer, 1 view subscription, 2 input, 4 lifecycle, 8 view listeners, 0 RAF, 0 timers | PASS |
| reload offers Continue; it restores day/place from the native namespace | PASS |
| no `/legacy/`, `artifact.html` or `createShell-*` request; no external request | PASS |
| no page or console errors | PASS |
| dispose removes the surface and reports `disposed` | PASS |
| zero counters after dispose | PASS |

Counters at save time: `{"sessions":1,"saveWriters":1,"inputListeners":2,"lifecycleListeners":4,
"viewListeners":8,"viewSubscriptions":1,"animationFrames":0,"timers":0}`; after `pagehide` all zero.

## Verification (after the last code edit, from `foundation/`)

| command | result |
| --- | --- |
| `npm run typecheck` | exit 0 (inner, web, tools) |
| `npm run lint` | exit 0, 66 files clean |
| `npm run arch:check` | exit 0, 66 files / 209 imports / 0 allowlist entries |
| `npm test` | exit 0: 13 architecture + 24 files / 276 unit |
| `npm run test:parity` | exit 0, 23 tests |
| `npm run test:save:browser` | exit 0, 7 tests |
| `npm run test:assets` | exit 0, 53 tests |
| `npm run test:legacy` | exit 0, 147 `node:test` cases + 62 save-compatibility checks |
| `npm run content:validate` | exit 0 |
| `npm run assets:verify` | exit 0 |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0, 20 checks (legacy shell on `/?mode=legacy`) |
| `npm run test:e2e:native` | exit 0, 18 checks |

`test:e2e` and `test:e2e:native` need a prior `npm run build`; `test:e2e` also needs the composed
legacy artifact (`node foundation/web/tools/build-legacy-artifact.mjs`, output is gitignored).

## Open items (explicit, not waived)

- Photo and audio platform seams are not bound to a feature in this slice: the engine's `photo`
  command reports its authored failure when no capture adapter exists, and no audio surface is
  rendered. They belong to `A.1.03.06` / `A.1.03.01`; no fake capture or silent mute shim was added.
- Minigame presentation is not wired; a minigame phase would render the world surface with an
  explicit "not wired" notice. The five rule machines are untouched and remain application-owned.
- Save deletion/import UI is not exposed; wave 1's `A1-SAVE-01` stays PARTIAL.
- Dialogue choices render and are clickable/digit-selectable, but the intro path in this slice has
  none; choice flows are exercised by unit tests, not the browser slice.
- The visual surface is a DOM adapter; Phase B still owns renderer replacement. No GPU/FPS claim.
- BFCache `pageshow` reloads the page instead of reviving a disposed runtime.
