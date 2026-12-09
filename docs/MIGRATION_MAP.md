# Three Seasons: One Summer — Migration Map

This map records what the V1 HTML artifact contains, how it relates to the V2 source tree, and
where each legacy responsibility moved. It is a provenance and ownership map, not a claim that
the migration is complete or behaviorally equivalent.

## 1. Artifact identity

All hashes are SHA-256 of the whole file as preserved in the working tree.

| Role | Path | Bytes | SHA-256 | Git |
| --- | --- | ---: | --- | --- |
| V1 legacy oracle | `Three Seasons_ One Summer.html.pre_overhaul_bak` | 1,761,090 | `a5e89196edf3e80129981b5439f716ee477126c39453c05647adcc463a602392` | untracked |
| V1 earlier localization snapshot | `Three Seasons_ One Summer.html.bak` | 1,505,879 | `2f1d4a19e3c7880a671f8214885a0b0d66fd2635947ed2a5821eaa3953b7529e` | untracked |
| V2 shipped build (tracked) | `index.html` | 5,409,153 | `131f95d0cf6833a14ba7011053d18dd4a6eaffefcf03f5c55e4d4223e730f1a1` | tracked at HEAD |
| V2 named build | `Three_Seasons_One_Summer.html` | 5,407,915 | `575ef2f3d28017c4566cd31e43aab1b9b60284a748ff6e91bb54233f25697483` | untracked |
| V2 named build | `Three Seasons_ One Summer.html` | 5,407,915 | `575ef2f3d28017c4566cd31e43aab1b9b60284a748ff6e91bb54233f25697483` | untracked |

V1 identification: 48 `window.TS_DATA` records, 27 JS module banners, 12 endings, 7 maps, no
`migrateSave`, no `relationship` / `promises` / `rival` / `rumors` / `memories` state.
V2 identification: 69 records, 38 modules, 15 endings, 11 maps, `Save.VERSION = 2`.

### `.bak` vs `.pre_overhaul_bak`

They have the same 48 data keys and the same 27 module blocks after normalizing line endings
(CRLF vs LF). One parsed value differs:

| Key | `.bak` serialized length | `.pre_overhaul_bak` serialized length |
| --- | ---: | ---: |
| `strings/vi.json` | 52,430 | 245,729 |

Use `.pre_overhaul_bak` as the V1 content oracle. Keep `.bak` as evidence of an earlier
localization state; do not collapse the two.

## 2. Baseline reconciliation (V2 source vs shipped HTML)

The authoritative V2 source is `data/` + `js/` + `tools/modules.json` + `tools/header.html` +
`tools/footer.html`, assembled by `tools/build.js`. The shipped files are snapshots:

| Check | Result |
| --- | --- |
| `index.html` data bundle vs `data/` | 69 keys, 0 added, 0 removed, 0 changed |
| `Three_Seasons_One_Summer.html` data bundle vs `data/` | 69 keys; `strings/ui.json` and `strings/vi.json` differ (older) |
| `index.html` embedded module code vs `js/` | `js/game/Render3D.js` and `js/game/UI.js` differ; all other 36 module blocks match |
| Named build embedded module code vs `js/` | same two modules differ |
| `composeHtml()` output size | 5,410,497 bytes |
| `composeHtml()` output equals any shipped HTML | no |

Consequences:

- `index.html` is a V2 shipped build with current data but stale `Render3D.js` / `UI.js`. It is not
  a byte-for-byte build of the current working tree.
- The two named HTML files are older still: their data bundle predates the current `strings/ui.json`
  and `strings/vi.json`.
- `tools/build.js` writes `Three_Seasons_One_Summer.html` and `Three Seasons_ One Summer.html`; it
  does not write `index.html`. Running the build in R00 would overwrite untracked user artifacts,
  so it must not be run as part of documentation or audit work.
- Do not label `index.html` "the source". Label it "V2 shipped build at HEAD".

## 3. Data file map

V1 has 48 records; V2 has 69. All 48 V1 keys still exist. 30 are deep-equal after JSON parsing;
18 changed; 21 were added; none were removed.

### 3.1 Added records (21)

| Added file | Purpose | V2 consumer |
| --- | --- | --- |
| `dialogue/promises.json` | Promise offer/accept/miss scenes | `PromiseManager`, `DialogueManager` |
| `dialogue/reconciliation.json` | Closure and staged repair scenes | `MemoryManager`, `RelationshipManager` |
| `dialogue/rival_mira.json` | Mira rivalry warning/confrontation | `RivalManager`, `EventManager` |
| `dialogue/rival_rin.json` | Rin rivalry warning/confrontation | `RivalManager`, `EventManager` |
| `dialogue/rival_yuki.json` | Yuki rivalry warning/confrontation | `RivalManager`, `EventManager` |
| `dialogue/rumors.json` | Rumor reveal/debunk scenes | `RumorManager` |
| `endings/consequences.json` | Damaged bond, bittersweet closure, self-inflicted loss | `EndingManager` |
| `events/promises.json` | 8 promise-linked events | `PromiseManager`, `EventManager` |
| `events/rival.json` | 3 rival warning/crisis events | `RivalManager`, `EventManager` |
| `events/rumors.json` | 5 rumor events | `RumorManager`, `EventManager` |
| `maps/cafe.json` | New cafe map | `World`, `Flow` |
| `maps/city.json` | New city map and connections | `World`, `Flow` |
| `maps/riverside.json` | New riverside map | `World`, `Flow` |
| `maps/shrine.json` | New shrine map | `World`, `Flow` |
| `memories.json` | 14 memories, 7 scar definitions | `MemoryManager` |
| `npc_schedules.json` | 18 NPC schedules | `NPCScheduleManager`, `Living` |
| `promises.json` | 8 commitment templates | `PromiseManager` |
| `relationship_profiles.json` | Per-heroine defaults, traits, descriptions | `RelationshipManager` |
| `rival_actions.json` | 6 Kaito action templates | `RivalManager` |
| `rumor_templates.json` | 3 rumor templates with truth/debunk data | `RumorManager` |
| `villager_network.json` | 8 adjacency edges | `RumorManager` |

### 3.2 Changed records (18)

| File | Change summary |
| --- | --- |
| `config.json` | Adds `initialAffection: 0`, `attachmentThreshold: 10`, `rivalryMinEscalationDays: 2`, `rivalryWarningIntervalDays: 2`, `rivalryCounterplayWindowDays: 2` |
| `decor.json` | Adds decor for `city`, `cafe`, `shrine`, `riverside`; square decor adjusted |
| `dialogue/group.json` | Removes `guard_mira/yuki/rin`; adds `lost_to_rival_*`; festival effects expanded; NTR choice effects reordered |
| `dialogue/mira_story.json` | `mira_e3.v2`, `mira_confession.s5` effects expanded |
| `dialogue/rin_story.json` | `rin_e1.game6`, `rin_e2.e2`, `rin_confession.yes6` effects expanded |
| `dialogue/yuki_story.json` | `yuki_e4.d12`, `yuki_confession.ks5` effects expanded |
| `events/group.json` | 21 → 24 events; conditions and priorities adjusted; day-14 dilemmas gated on `met_*` |
| `items/gifts.json` | Adds `manuscript_draft` (27 → 28 items) |
| `maps/arcade.json` | Rows, spawns, transitions changed; city link |
| `maps/beach.json` | Rows, spawns, transitions changed; riverside link |
| `maps/home.json` | `spawns.default` added |
| `maps/hotel.json` | `spawns.default` added |
| `maps/library.json` | `spawns.default` added |
| `maps/rooftop.json` | `spawns.default` added |
| `maps/square.json` | Rows, spawns, transitions changed; city link |
| `strings/ui.json` | 4 keys added: `tab.calendar`, `ui.tab.calendar`, `ui.stamp.region`, `ui.hint.look` |
| `villagers.json` | 14 → 17 villagers; adds `kenji`, `tanaka`, `patron` |
| `strings/vi.json` | 1,965 → 2,176 keys; calendar, rival, promise, rumor, memory text |

Unchanged (30): `activities.json`, `ambient.json`, `art.json`, `collectibles.json`, all three
`characters/*.json`, the four unchanged dialogue files (`mira_talk`, `rin_talk`, `yuki_talk`,
`random`), all four legacy `endings/*.json`, the four non-group event files (`mira`, `rin`, `yuki`,
`random`), the five `minigames/*.json`, the three `schedules/*.json`, `shops.json`, `tiles.json`,
`journal.json`.

## 4. Module map

V1: 13 core + 14 game = 27 module banners. V2: 20 core + 16 game = 36 JS modules, plus
`vendor/three.min.js` and `js/main.js` in `tools/modules.json` = 38 entries.

### 4.1 New V2 modules (9)

| Module | Responsibility | Legacy equivalent |
| --- | --- | --- |
| `js/core/RelationshipManager.js` | trust/security/resentment, statuses, scars | None; V1 had only affection and ad-hoc pull |
| `js/core/PromiseManager.js` | commitment lifecycle, conflicts, deadlines | None |
| `js/core/RivalManager.js` | Kaito phases, utility, intel, warnings, counterplay | Inline `GameState.stepSlot` pull block + guard/NTR dialogue |
| `js/core/RumorManager.js` | rumor diffusion, belief, debunk, intel | None |
| `js/core/MemoryManager.js` | durable memories, scars, ordered repair | None |
| `js/core/WorldTick.js` | deterministic daily pipeline | Inline day-rollover block in `GameState.stepSlot` |
| `js/core/NPCScheduleManager.js` | day/slot/weather NPC placement | None; `Living.js` ambient wandering only |
| `js/game/RenderFP.js` | software first-person fallback | None; V1 first person required Three.js |
| `js/game/ExpressionPortraits.js` | expression sheet data and inference support | None as a module; V1 used `Anime.js` expressions |

All 27 V1 modules still exist in V2. No module was removed. `ExpressionPortraits.js` has no
consumer found outside its own file in `js/`; treat its wiring as unverified.

### 4.2 Responsibility moves

| V1 responsibility | V1 location | V2 owner |
| --- | --- | --- |
| Daily pull / `near_*` / `rival_*` flags | `GameState.stepSlot` inline block, line 725 | `RivalManager.dailyTick`, `WorldTick.onNewDay` |
| Guard/NTR pressure scenes | `dialogue/group.json` `guard_*`, `ntr_*` | `dialogue/rival_*.json`; NTR still in `group.json` with stricter conditions |
| Save version handling | `SaveManager` v1, no migration | `SaveManager.migrateSave` and `load` |
| Day rollover side effects | `GameState.stepSlot` | `WorldTick.onNewDay` (promises, relationships, rival, rumors) |
| Ambient villagers | `Living.js` + `villagers.json` | `Living.js` + `NPCScheduleManager` + `npc_schedules.json` |

## 5. Save schema map (V1 → V2)

### 5.1 V1 state

`version: 1`, `playerName`, `day`, `slot`, `money`, `stats`, `affection`, `flags`, `inventory`,
`journal`, `forecast`, `location`, `seen`, `eventLog`, `talkCount`, `talkedToday`,
`giftedToday`, `outingLast`, `friends`, `npcChat`, `collected`, `photos`, `knowledge`, `ending`,
`playSlots`, `rngState`.

V1 has no migration hook: `SaveManager.VERSION = 1`, `load(slot)` calls
`GameState.deserialize(o.state)` directly, and `deserialize` copies only keys present in
`defaults()`. Unknown V2 structures are dropped.

### 5.2 V2 state additions

`version: 2`, `relationship`, `rival`, `promises`, `rumors`, `memories`, `meaningfulContact`.

Per heroine relationship state: `trust`, `security`, `resentment`, `commitment`, `status`,
`scars`, `lastMeaningfulContactDay`, `neglectDays`, `lastRepairedDay`.
Per heroine rival state: `phase`, `interest`, `influence`, `intel`, `strategy`,
`lastActionDay`, `lastAction`, `lastActionDays`, `warningCount`, `warningDay`,
`cooldownUntilDay`, `lastDeescalatedDay`, `confrontationOutcome`, `daysInPhase`.

### 5.3 Migration rules implemented in `SaveManager.migrateSave`

Applied when `version` is missing or `< 2`. Affection values are preserved exactly.

| V1 flag state | V2 `relationship.status` | V2 `rival.phase` | Other side effects |
| --- | --- | --- | --- |
| `lost_<h>` | `lost` | `won` | `romance_<h>` removed, `near_<h>` and `rival_<h>` set, trust 20 / security 10 / resentment 40 |
| `committed` + `romance_<h>` | `dating` | `withdrawn` | `met_<h>` set, near/rival false, trust 75 / security 80 / resentment 0 |
| `romance_<h>` only | `close` | `courting` | `met_<h>` set, trust 65 / security 65 |
| `rival_<h>` | `strained` | `threatening` | `met_<h>`, `near_<h>`, `rival_<h>` set, trust 35 / security 30 / resentment 30 |
| `near_<h>` | `close` | `courting` | `met_<h>` set, `rival_<h>` false, trust 50 / security 45 |
| `met_<h>` | `acquaintance` | `dormant` | none |
| none | `unmet` | `dormant` | near/rival/lost/romance cleared |

Missing sub-systems are initialized with empty collections. `state.version` becomes 2. The
migration does not execute crisis or first-time punishment scenes; it only reconstructs state.

### 5.4 Fixtures

`tests/fixtures/legacy_saves.json` contains 11 V1 cases, also tabulated in
`docs/MIGRATION.md`: default new game, met only, Kaito near, Kaito rival, lost heroine, loss with
aftermath, committed romance, uncommitted romance, conflicting lost+romance, multi-heroine
asymmetric, corrupted partial. `tests/legacy_migration_fixtures.test.js` references them. A
companion executed-behavior record is maintained in `docs/SAVE_COMPATIBILITY.md`; this map does not
re-run or certify its results.

### 5.5 Directional compatibility

| Direction | Behavior | Evidence |
| --- | --- | --- |
| V1 save → V2 | `migrateSave` reconstructs V2 structures; affection preserved | Source inspection of `SaveManager`; fixtures exist; not run here |
| V2 save → V1 | V1 `deserialize` keeps `version: 2` but drops `relationship`, `rival`, `promises`, `rumors`, `memories`, `meaningfulContact`; a subsequent V1 save is structurally inconsistent | Reproduced in `KNOWN_LEGACY_ISSUES.md` L-05 |
| V2 save → V2 | `deserialize` merges known structures and fills defaults | Source inspection; round-trip test exists but was not run |

## 6. Content and route map

### 6.1 Maps

| Map | V1 | V2 | V2 change |
| --- | --- | --- | --- |
| `home` | yes | yes | `spawns.default` |
| `beach` | yes | yes | rows, transitions to riverside, spawns |
| `library` | yes | yes | `spawns.default` |
| `hotel` | yes | yes | `spawns.default` |
| `rooftop` | yes | yes | `spawns.default` |
| `arcade` | yes | yes | rows, transitions to city, spawns |
| `square` | yes | yes | rows, transitions to city, decor |
| `cafe` | no | yes | new |
| `city` | no | yes | new, links square/arcade |
| `riverside` | no | yes | new, links beach |
| `shrine` | no | yes | new |

### 6.2 Endings

V1: 12 — `ending_mira`, `ending_yuki`, `ending_rin`, `ending_friendship`, `ending_lonely`,
`ending_lost_{mira,yuki,rin}`, `ending_empty_{mira_yuki,yuki_rin,mira_rin}`, `ending_nobody`.
V2: 15 — the same 12 plus `ending_damaged_bond_mira` (priority 105),
`ending_bittersweet_closure` (65), `ending_self_inflicted_loss` (70).

### 6.3 Systems content

| Content | V1 | V2 |
| --- | ---: | ---: |
| Promises | 0 | 8 |
| Rival actions | 0 | 6 |
| Rumor templates | 0 | 3 |
| Villager network edges | 0 | 8 |
| Memories | 0 | 14 |
| Scar definitions | 0 | 7 |
| NPC schedules | 0 | 18 |
| Villagers | 14 | 17 |
| Gifts | 27 | 28 |
| Activities | 15 | 15 |
| Shops | 6 | 6 |
| Minigames | 5 | 5 |
| UI string keys | 213 | 217 |
| Vietnamese string keys | 1,965 | 2,176 |

## 7. Build and test map

- Build order is authoritative in `tools/modules.json`: 20 core modules, then game modules with
  `vendor/three.min.js` between `Anime.js` and `Render25.js`, then `RenderFP.js` before `World.js`,
  then `main.js`, then `ExpressionPortraits.js`. `tools/build.js` also injects
  `js/game/EmbeddedArt.js` before the data bundle.
- `tools/build.js` bundles all 69 `data/**/*.json` records into `window.TS_DATA`, then every
  module, and writes only the two named HTML targets.
- Existing test files cover V2 systems (see `docs/FEATURE_INVENTORY.md` §3). No original
  `tests/*.test.js` loads V1; a separate V1 boot/fixture harness now exists under `tests/legacy/`
  (peer R00.06 work) and was not executed for this map.
- Verification for this map: legacy and current bundles were parsed and compared by key; artifact
  hashes and sizes were read directly; module blocks were compared to their source files. No test
  suite was executed.

## 8. Preservation rules for R00

1. Never overwrite `Three Seasons_ One Summer.html.pre_overhaul_bak` or
   `Three Seasons_ One Summer.html.bak`. They are untracked local history and the only V1 oracles.
2. Do not run `tools/build.js` during R00. It rewrites the two named untracked HTML files.
3. Do not treat `index.html` as a source build; it is the tracked V2 shipped snapshot with stale
   `Render3D.js` / `UI.js`.
4. If a future step must rebuild, write to a new path and compare hashes before replacing any
   tracked artifact.
5. Any change to `data/` or `js/` invalidates the source-composition byte count; recompute rather
   than reuse the numbers in §2.
