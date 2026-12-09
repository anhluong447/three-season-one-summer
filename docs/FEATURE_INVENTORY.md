# Three Seasons: One Summer — Feature Inventory

Scope: the preserved V1 artifact (`Three Seasons_ One Summer.html.pre_overhaul_bak`) and the
current V2 source tree (`data/`, `js/`, `tools/`, assembled by `tools/build.js`). This document
records what exists, where it is implemented, and how it should be tested. It does not assert
that V1 and V2 behave identically.

## Evidence status

- Source inspection only: all counts and ownership below were read from the checked-in source,
  the V1 inline bundle, and the shipped HTML artifacts.
- Two read-only Node probes were used: one loads the V1 inline core into a `vm` context; one
  loads the current core through `tests/harness.js`. They are described in
  `docs/KNOWN_LEGACY_ISSUES.md`. Neither is the project test suite.
- No test suite, build, formatter, or linter was run for this inventory. "Existing test
  references" names files that reference a module; it does not claim they pass.
- No behavioral parity between V1 and V2 is claimed or implied.

## 1. Baseline artifacts

| Artifact | Bytes | SHA-256 (first 16) | Git | Revision | Data records | JS modules | Endings | Maps |
| --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: |
| `Three Seasons_ One Summer.html.pre_overhaul_bak` | 1,761,090 | `a5e89196edf3e801` | untracked | V1 legacy oracle | 48 | 27 | 12 | 7 |
| `Three Seasons_ One Summer.html.bak` | 1,505,879 | `2f1d4a19e3c7880a` | untracked | V1 legacy, reduced `strings/vi.json` | 48 | 27 | 12 | 7 |
| `index.html` | 5,409,153 | `131f95d0cf6833a1` | tracked | V2 shipped build | 69 | 38 | 15 | 11 |
| `Three_Seasons_One_Summer.html` | 5,407,915 | `575ef2f3d28017c4` | untracked | V2 named build, stale strings | 69 | 38 | 15 | 11 |
| `Three Seasons_ One Summer.html` | 5,407,915 | `575ef2f3d28017c4` | untracked | same bytes as above | 69 | 38 | 15 | 11 |
| Current source composition | 5,410,497 | not recorded here | working tree | `data/` + `js/` + `tools/*` | 69 | 38 | 15 | 11 |

The `.bak` and `.pre_overhaul_bak` files contain the same 27 module blocks modulo line endings
(CRLF vs LF); their only parsed-data difference is `strings/vi.json` (52,430 vs 245,729 serialized
characters). Use `.pre_overhaul_bak` as the V1 content oracle because it has the fuller Vietnamese
table. `index.html` carries the current `data/` bundle exactly, but its embedded
`js/game/Render3D.js` and `js/game/UI.js` differ from the working source; see
`docs/MIGRATION_MAP.md` §2.

## 2. Original V1 feature inventory

V1 is one 1.76 MB HTML file with 31 `<script>` blocks: bootstrap, one `window.TS_DATA` bundle,
27 module banners, `vendor/three.min.js`, and `js/main.js`.

Test-state note: no original `tests/*.test.js` file loads the V1 artifact; the tests named below
target current core. A separate V1 boot/fixture harness now exists under `tests/legacy/` (peer
R00.06 work, described in `docs/SAVE_COMPATIBILITY.md`). It was not executed for this inventory,
so "None" in the V1 table means "no original suite coverage".

| Feature | V1 implementation | V1 data | V1 tests found |
| --- | --- | --- | --- |
| 30-day calendar, 4 slots, weekday, seeded weather forecast | `js/core/GameState.js` (`newGame`, `_buildForecast`, `stepSlot`, `weekday`, `weather`) + `js/core/Flow.js` | `config.json` (14 keys) | None that loads the V1 artifact. `tests/p0_baseline.test.js` and `p0_reproduce_defects.test.js` exercise current core only. |
| Money, charm/intellect/fitness, inventory | `GameState.addMoney`, `addStat`, `addItem`, `removeItem` | `config.json`, `items/gifts.json` (27 items) | None dedicated. |
| Hidden affection 0–100, half-hearts, 3 stages, nicknames | `js/core/AffectionManager.js` | `characters/{mira,yuki,rin}.json`, `config.stageThresholds` | `p0_reproduce_defects.test.js` asserts the V1 70-affection baseline while loading the current core; it is a historical reproduction, not a V2 guard. |
| Talk / gift / outing actions and slot costs | `Flow.startTalk`, `giveGift`, `outings`, `startOuting` | `dialogue/*_talk.json`, `characters/*.outings`, `items/gifts.json` | None dedicated. |
| 15 activities and jobs (training, study, social, 5 jobs, fishing, 3 cooking) | `Flow.activityState`, `doActivity` | `activities.json` | None dedicated. |
| 6 shops and gift purchases | `Flow.buy`; `Screens.openShop` | `shops.json`, `items/gifts.json` | None dedicated. |
| Dialogue graph engine, choices, typewriter UI, portraits | `js/core/DialogueManager.js`; `js/game/UI.js`; `js/game/Screens.js` | `dialogue/` (9 files) | None that loads V1. |
| Event triggers `meet` / `menu` / `enter` / `forced`, once/cooldown/chance | `js/core/EventManager.js`; `Flow.autoEvent`, `startEvent` | `events/` (5 files) | None that loads V1. |
| Condition DSL and effect commands | `js/core/Conditions.js`, `js/core/Effects.js` | Conditions embedded in dialogue/events | None that loads V1. |
| Naive Kaito pressure: daily `knowledge.pull`, hard-coded 3 heroines, `near_*`/`rival_*` flags, guard/NTR dialogues | `GameState.stepSlot` inline block (line 725); `dialogue/group.json` guard/NTR nodes; `pullcut_*` effects | `dialogue/group.json`; no rival data file | `p0_reproduce_defects.test.js` names the behavior, but runs current core. |
| 7 top-down maps, collision, transitions, hotspots, ambient NPCs | `js/game/World.js`; `js/game/Living.js` | `maps/` (7 files), `tiles.json`, `decor.json`, `villagers.json` (14 villagers) | None that loads V1. |
| 3D renderer (Three.js), HD-2D tilted renderer, flat canvas, first-person Three.js controls | `Render3D.js`, `Models.js`, `Render25.js`, `World.js`, `FirstPerson.js`, `Art.js`, `Anime.js` | `art.json`, `decor.json`, `tiles.json` | None that loads V1. |
| DOM overlay: HUD, toasts, dialogue box, choices, menus, phone (status/items/hearts/journal/places/system), title, save/load, settings | `js/game/UI.js`, `js/game/Screens.js` | `strings/ui.json` (213 keys) | None that loads V1. |
| 5 minigames: race, quiz, piano, fishing, cooking | `js/game/MiniGames.js`; tier reported to dialogue | `minigames/` (5 files) | None. The file header at line 6832 still says "three small games" while five are implemented (lines 7044, 7126). |
| Collectibles: 4 sets, 23 items; in-game photo album | `js/game/Collect.js`; phone collection/album screens | `collectibles.json`, `art.json` | None dedicated. |
| Journal entries and duplicates suppression | `GameState.addJournal` | `journal.json` | None dedicated. |
| 3 manual save slots + autosave in localStorage | `js/core/SaveManager.js` (`VERSION = 1`, no `migrateSave`) | none | `p0_baseline.test.js` save round-trip targets current core. |
| 12 endings: 3 romance, 3 lost, 3 empty-pair, friendship, lonely, nobody | `js/core/EndingManager.js` (highest-priority matching `cond`) | `endings/{mira,yuki,rin}.json` + `endings/shared.json` (9 entries) | None that loads V1. |
| English inline strings with Vietnamese override table | `js/core/Strings.js` | `strings/ui.json` (213), `strings/vi.json` (1,965) | None that loads V1. |
| Synthesized music/SFX with optional files | `js/core/AudioManager.js` | `art.json` audio references | None dedicated. |
| Single-file packaging | `tools/build.py` and `tools/build.js`, `header.html`, `footer.html` | all of the above | None loads the V1 artifact. |

V1 feature totals: 48 data records, 27 JS modules, 12 endings, 7 maps, 14 villagers, 15
activities, 6 shops, 27 gifts, 5 minigames, 3 heroines.

## 3. Current V2 feature inventory

V2 is the same architecture with psychology, commitments, an autonomous rival, rumors,
memories, NPC schedules, a software first-person renderer, and four additional maps.

| Feature | Owner (V2 source of truth) | Data | Existing test references (not a pass claim) | Test plan |
| --- | --- | --- | --- | --- |
| 30-day calendar, 4 slots, seeded weather, day rollover | `js/core/GameState.js` (`defaults`, `newGame`, `stepSlot`); `Flow._advance`; `WorldTick.onNewDay` | `config.json` (19 keys), forced weather days 10/20/30 | `p0_baseline.test.js`; `p1_rivalry.test.js` | Keep deterministic rollover boundary tests (slot 3 → day+1); assert one `WorldTick` per day; verify no double tick on load. |
| Affection, half-hearts, stages, nicknames | `js/core/AffectionManager.js`; `GameState.defaults` | `characters/*.json`; `config.initialAffection = 0` | `p0_baseline`, `p1_rivalry`, `p0_reproduce_defects` | Assert new game starts at 0 for all three; clamp 0–100; repeat-talk half gain; gift deltas. |
| Talk / gift / outing, villager friendship, favors, gossip | `Flow.startTalk`, `giveGift`, `outings`, `npcChat`, `npcFavor*`, `npcGossip*`; `Screens` | `characters/*.outings`, `items/gifts.json`, `villagers.json` | `playtest_fixes.test.js` (villager names/visibility); no dedicated action tests | Test slot costs, once-per-day gift limits, known-gift labels, friendship thresholds, favor completion, gossip prerequisites. |
| Activities, jobs, cooking/fishing, shops, economy | `Flow.activityState`, `doActivity`, `buy`; `GameState.addMoney`, `addStat`, `addItem` | `activities.json` (15), `shops.json` (6), `items/gifts.json` (28) | No dedicated test references these Flow methods | Test slot/price/weather gates, earn amounts, stat caps, cook/fish result effects, shop stock and insufficient funds. |
| Trust / security / resentment, status lifecycle, scars | `js/core/RelationshipManager.js` | `relationship_profiles.json`; `memories.json` scar definitions; `dialogue/group.json` | `p2_p3_psychology_promises.test.js`; `p5_p6_rumors_reconciliation.test.js`; `defects_regression.test.js`; `balance_sim.js` | Add invariant tests for every status transition, scar severity, neglect drift; include the `gs.relationships` typo regression described in `KNOWN_LEGACY_ISSUES.md` V2-01. |
| Promises: offer/accept/decline/cancel/complete/miss, deadlines, conflicts, attendance | `js/core/PromiseManager.js`; `WorldTick.onNewDay`; `Effects`; `Flow.resolvePlace` | `promises.json` (8), `events/promises.json` (8), `dialogue/promises.json` (8) | `p2_p3`, `defects_regression`, `playtest_fixes`, `balance_sim` | Test lifecycle matrix, same-day/same-slot conflict, late offer rejection, completion gating by day/slot/place, miss consequences, cancel effects. |
| Kaito autonomous planner: phases, influence, intel gating, warnings, counterplay | `js/core/RivalManager.js`; `WorldTick` | `rival_actions.json` (6), `events/rival.json` (3), `dialogue/rival_*.json` (2 each) | `p1_rivalry`, `p4_kaito_planner`, `defects_regression`, `balance_sim` | Assert eligibility requires met + attachment; warning precedes fracture by configured days; counterplay de-escalates; cooldown prevents relapse; seed determinism. |
| Rumor network: spawn, diffusion on edges, belief, debunk, Kaito intel | `js/core/RumorManager.js`; `WorldTick` | `rumor_templates.json` (3), `villager_network.json` (8 edges), `events/rumors.json` (5), `dialogue/rumors.json` | `p5_p6`, `defects_regression` | Test truth vs false debunk, invalid evidence, player-known vs omniscient journal, network path restrictions, causal spawn gates. |
| Memories and multi-step scar repair | `js/core/MemoryManager.js`; `RelationshipManager.scar` | `memories.json` (14 memories, 7 scars), `dialogue/reconciliation.json` (3) | `p5_p6`, `defects_regression`, `balance_sim` | Test ordered repair steps, wrong-step rejection, idempotent record, alias handling, closure/reconciliation reachability. |
| Dialogue/event engine, condition DSL, effects | `js/core/DialogueManager.js`, `EventManager.js`, `Conditions.js`, `Effects.js`, `DataStore.js` | `dialogue/` (13 files), `events/` (8 files, 41 forced / 12 enter / 14 meet / 6 menu) | `validator.js`; `p0_baseline`; all P-series suites | Keep schema/reference validation; add branch-reachability and effect coverage per dialogue. |
| World maps, transitions, hotspots, collisions | `js/game/World.js`; `Flow.setLocation`, `spawnPos`; map data | `maps/` (11), `tiles.json`, `decor.json` | `playtest_fixes.test.js` (spawns, transitions, 11 maps, riverside bridge) | Add automated walkability and round-trip transition checks for every exit; assert every event/promise `place` exists. |
| NPC daily schedules and ambient life | `js/core/NPCScheduleManager.js`; `js/game/Living.js`; `World.ambient` | `npc_schedules.json` (18 NPCs), `villagers.json` (17), `ambient.json` | `playtest_fixes.test.js` (NPC scheduling, villager visibility) | Test schedule resolution by day/slot/weather, map presence counts, fallbacks for missing schedules. |
| Rendering: 3D, HD-2D, flat, first person, software fallback | `Render3D.js`, `Models.js`, `Render25.js`, `World.js`, `FirstPerson.js`, `RenderFP.js`, `Art.js`, `Anime.js`, `ExpressionPortraits.js`, `FX.js`, `Input.js` | `art.json`, `decor.json`, `tiles.json`, embedded art | `playtest_fixes.test.js` (sprites, proportions, FPV billboards, models, skies, audio) | Add renderer smoke tests for each mode without asserting pixels; verify software fallback selects when WebGL is unavailable. |
| UI: HUD, toasts, dialogue, choices, phone tabs (status/hearts/items/journal/places/calendar/system), title, save/load, settings, endings | `js/game/UI.js`, `js/game/Screens.js` | `strings/ui.json` (217), `strings/vi.json` (2,176) | `playtest_fixes.test.js` (spawns, expression inference, localization); `defects_regression` uses DM/UI indirectly | Add DOM-level keyboard navigation tests for each screen and a no-raw-key assertion for both languages. |
| Minigames: race, quiz, piano, fishing, cooking | `js/game/MiniGames.js`; dialogue tier results | `minigames/` (5) | No dedicated test references `TS.MiniGames`; `tests/validator.js` does not cover minigame files | Test tier boundaries, false-start penalty, skip path, score→tier mapping, completion effects. The "three small games" header is stale in both revisions. |
| Collectibles and photo album | `js/game/Collect.js`; phone collection/album screens | `collectibles.json` (4 sets, 23 items), `art.json` | None dedicated | Test ownership counts, hidden-condition reveal, duplicate collection, photo cap (30) and delete. |
| Audio: procedural BGM/SFX, volume settings | `js/core/AudioManager.js` | `art.json` audio; per-map tracks | `playtest_fixes.test.js` Test 18 checks map-specific tracks/ambience data | Add settings persistence and mute/volume tests; verify no missing-track crash. |
| Save/load: 3 slots + autosave, v2 schema, v1 migration | `js/core/SaveManager.js` (`VERSION = 2`, `migrateSave`, `load` calls it); `Screens.openSaveLoad` | `tests/fixtures/legacy_saves.json` (11 fixtures) | `p0_baseline` round-trip; `legacy_migration_fixtures.test.js`; `defects_regression` | Run the 11 fixtures in a dedicated suite; add v2 round-trip equality, corrupt payload, missing structures, and legacy→v2→legacy data-loss assertions. |
| 15 endings and consequence priority | `js/core/EndingManager.js`; ending `cond`/`priority` | `endings/` (15: 12 legacy + 3 consequences) | `defects_regression` NEW-01; `balance_sim` | Assert every ending is reachable and priority ordering is deterministic; specifically test that one lost heroine does not erase another active romance's `committed` state. |
| Localization: English inline + Vietnamese table | `js/core/Strings.js`; `T()` in UI/Screens | `strings/ui.json`, `strings/vi.json` | `playtest_fixes.test.js` localization and no-raw-key checks; `defects_regression` | Add key-coverage diff between English and Vietnamese, fallback behavior, and language switch persistence. |
| Build and packaging | `tools/build.js`, `tools/modules.json`, `tools/header.html`, `tools/footer.html`; `tools/lib/project.js` | 69 JSON records, 38 modules | `p0_baseline.test.js` checks the named HTML bundle; provenance manifest tooling | Assert composed HTML has 69 records, module order, no duplicate markers, and does not equal legacy artifacts. |

V2 feature totals: 69 data records, 38 modules (20 core + 16 game + vendor + main), 15 endings,
11 maps, 17 villagers, 18 NPC schedules, 8 promises, 3 rumor templates, 6 rival actions, 14
memories, 7 scars, 15 activities, 6 shops, 28 gifts, 5 minigames.

## 4. Ownership map

"Owner" here means the implementation source of truth for a feature, not a team or agent
assignment.

| Area | Primary owner | Supporting owners |
| --- | --- | --- |
| Time, weather, persistence of state | `js/core/GameState.js` | `WorldTick.js`, `Flow.js`, `SaveManager.js` |
| Affection and hearts | `js/core/AffectionManager.js` | `GameState.js`, `UI.js` |
| Psychology, statuses, scars | `js/core/RelationshipManager.js` | `MemoryManager.js`, `Effects.js`, `SaveManager.js` |
| Commitments | `js/core/PromiseManager.js` | `WorldTick.js`, `Effects.js`, `Flow.js`, `Screens.js` |
| Rival | `js/core/RivalManager.js` | `WorldTick.js`, `GameState.flag`, `SaveManager.js` |
| Rumors | `js/core/RumorManager.js` | `WorldTick.js`, `RelationshipManager.js` |
| Memories/reconciliation | `js/core/MemoryManager.js` | `RelationshipManager.js`, `DialogueManager.js` |
| Dialogue/events/conditions/effects | `DialogueManager.js`, `EventManager.js`, `Conditions.js`, `Effects.js` | `DataStore.js` |
| World/exploration | `js/game/World.js` | `Flow.js`, map data, `Living.js` |
| NPC schedules | `js/core/NPCScheduleManager.js` | `Living.js`, `npc_schedules.json` |
| Rendering/art | `js/game/*` renderers | `Art.js`, `Anime.js`, embedded art |
| UI/screens/phone | `js/game/UI.js`, `js/game/Screens.js` | `Strings.js`, `AudioManager.js` |
| Minigames | `js/game/MiniGames.js` | `dialogue/*` tier consumers |
| Collectibles/album | `js/game/Collect.js` | `Screens.js`, `art.json` |
| Endings | `js/core/EndingManager.js` | `data/endings/*`, condition DSL |
| Build/packaging | `tools/build.js` | `tools/modules.json`, `header.html`, `footer.html`, `tools/lib/project.js` |

## 5. Test plan priorities

1. Legacy characterization coverage. The original `tests/*.test.js` suite has no V1 loader; a V1
   boot/fixture harness now exists under `tests/legacy/` (peer R00.06 work). Reuse that boot path
   and pin the five documented baseline behaviors in `KNOWN_LEGACY_ISSUES.md`: 70 affection, unmet
   pull/rival flags by day 4, day-4 NTR eligibility, day-14 dilemma eligibility, and v2-state loss
   on legacy load. Assert V1 behavior as history, not desired behavior.
2. Migration suite. Run the 11 `tests/fixtures/legacy_saves.json` cases plus v2 round-trip and
   corrupt payloads. Include a v2→legacy→v2 loss test to prove the structural drop.
3. Current invariants. Add tests for the `RelationshipManager` plural-field defect (V2-01),
   promise conflict/completion guards, rival warning/counterplay intervals, and rumor
   truth/debunk behavior.
4. Content integrity. Validate every event/promise/dialogue `place`, `next`, `cond`, and effect
   reference against the 11-map, 69-file bundle; assert both language tables cover all keys.
5. UI/minigame/collectible coverage. These areas have data validation or playtest assertions but
   no dedicated unit suite. Add deterministic, DOM-light tests for tier mapping, keyboard
   navigation, collection counts, and album cap.
6. Artifact guard. A test that hashes the two legacy backups and asserts they are unchanged;
   never rebuild over them. See `docs/MIGRATION_MAP.md` §8.

## 6. Known inventory gaps

- `docs/LEGACY_SYSTEMS_ARCHITECTURE.md` (formerly `docs/ARCHITECTURE.md`) says 62 JSON data files; the actual bundle is 69.
- `js/game/MiniGames.js` header says three games; five are implemented in both V1 and V2.
- `index.html` embeds current data but stale `Render3D.js` and `UI.js`; do not treat it as a
  byte-for-byte build of the working source.
- No original `tests/*.test.js` file loads the V1 artifact, so every V1 behavior claim rests on
  source inspection or the probes in `KNOWN_LEGACY_ISSUES.md`. The newer `tests/legacy/` harness
  was not run for this inventory.
