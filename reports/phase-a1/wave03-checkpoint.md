# Wave 3 checkpoint — full native playable integration and save UI

Status: **Gate A1-3 PASS for the integrated playable path; Gate A1-4 save UI PASS.** Waves 0–2
gates remain as recorded. Commit: local `a1-playable` on `renaissance/phase-a1` (not pushed, not
merged). Wave 4 (`A.1.05` route/coverage + `A.1.06` full N01–N30 E2E + `A.1.07` assets) not started.

## What changed

`src/presentation/native/` is now the actual game surface, not a slice:

- `nativeView.ts` — title (name, new/continue, save manager, import, settings, locale), HUD,
  authored map grid with actors/collectibles/focus, interaction menus, dialogue with locked-choice
  hints, five minigame panels, ending screen, album, settings and the save/import modals. One
  delegated click/change/keydown listener set; the DOM tree is built once.
- `nativeController.ts` — intents for every wired command, MVI modal state, save/export/import/
  delete, locale/settings, first-person input, minigame presses/skip, and one frame loop shared by
  grid movement, FP camera and minigame ticks. `onIdle` refreshes focus after the final step.
- `nativeInput.ts` — keyboard routing with one consumer per action: dialogue advance/choices,
  menu digits, modal hotkeys (Tab/J/H/I/M/K/C, Esc), P photo, V camera, E/Enter interact,
  game-specific minigame keys, pointer-lock look.
- `nativeSettings.ts` — persisted presentation preferences under
  `threeSeasons.renaissance.settings` (never a gameplay save key).
- `photoCapture.ts` — real offscreen-canvas thumbnail of the current map, passed to the engine as
  the capture port; metadata, ids, cap and affection stay domain-owned.
- `src/infrastructure/browser/download.ts` — portable-save download sink.

Application/domain boundary changes are additive and typed:

- `GameCommand` gains `deleteSave` and `importSave`; `PHASE_COMMAND_ALLOWLIST` and the runtime
  mirror allow them on title/exploration (delete also at ending).
- `GameSession.exportSave(slot)` is a read-only query over the same store.
- `RuntimeProjection` gains `menus` (activity status, shop stock with live affordability,
  appointments), `ending` (authored title/epilogue), and world `actors`/`collectibles`.
- Save deletion is one native tombstone write; a title-only delete is a metadata command that
  publishes title state with no snapshot. Portable import rejects empty/future/malformed payloads
  before live state changes and never writes a slot.
- `EngineRuntime` caches state-derived projection data per accepted command, so first-person frames
  do not re-evaluate every activity/shop/collectible condition at 60fps.

## Evidence

`reports/phase-a1/browser/native-e2e.json` — 34 checks against the served `foundation/dist`
production build with real Playwright typing/clicks/held keys. New screenshots:
`native-exploration.png`, `native-minigame.png`, `native-ending.png`.

| check | result |
| --- | --- |
| native runtime identity / no legacy global, iframe or artifact link | PASS |
| en/vi relabels the same UI without a dispatch (revision unchanged) | PASS |
| title manager lists a legacy slot; delete leaves a native tombstone and every legacy byte | PASS |
| start from typed name reaches the authored intro; intro settles into Home | PASS |
| gameplay writes only the native save namespace; settings keep their own key | PASS |
| save metadata comes from the native snapshot | PASS |
| one session/writer/subscription; 3 input, 5 lifecycle, 3 view listeners; 0 frames/timers | PASS |
| export downloads portable JSON; native delete tombstones; import resumes day/place without a write | PASS |
| phone opens six tabs, switches to hearts and closes without dispatching or spending a slot | PASS |
| P captures a real jpeg thumbnail; album lists it; removal goes through `removePhoto` | PASS |
| first-person toggle runs the continuous camera on the one frame loop | PASS |
| authored Home → Town Square → Beach transitions by walking | PASS |
| heroine menu opens; talk reaches a choice; one click = one revision; dialogue settles | PASS |
| beach stall lists authored stock; purchase charges the authored price once | PASS |
| fishing machine reacts to real keys and its timer; skip settles once back to world | PASS |
| imported V1 endgame renders the authored title/epilogue; restart starts a fresh intro with save bytes intact | PASS |
| no legacy request, no external request, no page/console errors | PASS |
| dispose removes the surface; every counter is zero | PASS |

Application evidence: `tests/application/r02/wave3SaveUi.test.ts` (tombstone/no-resurrection,
title delete, export→import roundtrip without a write, malformed/future import, dialogue-phase
refusal) and `tests/data/content/mapCatalog.test.ts` (all 11 maps reachable through authored
transitions, every target spawn exists).

## Verification (after the last code edit, from `foundation/`)

| command | result |
| --- | --- |
| `npm run typecheck` | exit 0 (inner, web, tools) |
| `npm run lint` | exit 0, 69 files clean |
| `npm run arch:check` | exit 0, 69 files / 220 imports / 0 allowlist entries |
| `npm test` | exit 0: 13 architecture + 25 files / 282 unit |
| `npm run test:parity` | exit 0, 23 tests |
| `npm run test:save:browser` | exit 0, 7 tests |
| `npm run test:assets` | exit 0, 53 tests |
| `npm run test:legacy` | exit 0, `node:test` cases + 62 save-compatibility checks |
| `npm run content:validate` | exit 0 |
| `npm run assets:verify` | exit 0 |
| `npm run build` | exit 0 |
| `npm run test:e2e` | exit 0 (legacy shell on `/?mode=legacy`) |
| `npm run test:e2e:native` | exit 0, 34 checks |

`test:e2e` and `test:e2e:native` require a prior `npm run build`; `test:e2e` also requires the
composed legacy artifact (`node foundation/web/tools/build-legacy-artifact.mjs`, gitignored).

## Open items (explicit, not waived)

- A from-scratch romance-ending route is not claimed: the browser proof imports a real V1 endgame
  save to verify ending rendering, reset and restart. The full N01–N30 ending/route matrix is
  `A.1.05`/`A.1.06`.
- All five minigames have wired controls and machine commands; the browser run reached fishing only
  (race/quiz/piano are dialogue-gated at later affection stages). Their machines keep unit/parity
  coverage; per-route browser entry is Wave 4 work.
- The native build still has no audio engine. Settings persist master/music/sfx levels and say so;
  no fake mute shim was added.
- The world surface remains a DOM grid adapter (plus first-person mapping); Phase B owns the
  renderer replacement. No GPU/FPS claim.
- Photo thumbnails are generated at 480×270 JPEG; the domain cap (30) can shift the oldest photo out
  of the album, which is the authored rule.
