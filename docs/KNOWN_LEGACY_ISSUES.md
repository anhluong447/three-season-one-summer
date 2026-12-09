# Three Seasons: One Summer — Known Legacy Issues

Scope: concrete defects in the preserved V1 artifact
`Three Seasons_ One Summer.html.pre_overhaul_bak`, plus revision differences that matter when
migrating. V2 source-level observations are labelled separately. A "source present" note
does not imply a fix or a passing check. The approved R00 V2 content repairs are listed in §9.

## Method

- Baseline V1: `Three Seasons_ One Summer.html.pre_overhaul_bak`, 1,761,090 bytes, 48 data
  records, 27 modules. Repository HEAD for this pass: `b449855`.
- V1 probe: extract the 13 `js/core/*` module blocks and the `window.TS_DATA` bundle from the
  inline HTML, load them into a Node `vm` context with `window === globalThis`, run
  `TS.Flow.newGame('Tester')`, and advance the clock. No browser, no project test harness.
- V2 probe: load the current core through `tests/harness.js` and run the equivalent scenario.
- Neither probe is the project test suite. No suite, build, or linter was run. Results below are
  the observed probe output.

## Defect summary

| ID | Severity | Defect | V1 anchor |
| --- | --- | --- | --- |
| L-01 | High | New game forces all three heroines to 70 affection, including unmet heroines | `GameState.js` line 670 |
| L-02 | High | Every non-lost heroine accumulates Kaito "pull" every day without being met | `GameState.js` line 725 |
| L-03 | High | NTR event can become eligible for an unmet heroine on day 4 evening | `events/group.json` `ntr_*` conditions |
| L-04 | High | Day-14 dilemma can trigger for heroines never met, because affection is 70 | `events/group.json` `group_dilemma_*` conditions |
| L-05 | High | V1 has no save migration; loading a V2 state silently drops all V2 structures | `SaveManager.js` line 1303 and `load` line 1346; `GameState.deserialize` line 689 |
| L-06 | Medium | V1 ships only 12 endings and none of the consequence endings | `endings/` data |
| L-07 | Low | Minigame module header says three games while five are implemented | `MiniGames.js` line 6832; implementations at 7044 and 7126 |

Capability gaps that are not defects are listed in §4. V2-only observations are in §5.

## L-01 — New game forces 70 affection on unmet heroines

V1 `GameState.newGame` builds defaults with affection 0, then unconditionally overwrites:

```js
// Three Seasons_ One Summer.html.pre_overhaul_bak:670
['mira','yuki','rin'].forEach((h)=>{ this.affection[h] = 70; });
```

Observed V1 probe output immediately after `newGame`:

```json
{ "mira": 70, "yuki": 70, "rin": 70 }
```

Impact: every affection-gated scene, including the day-14 dilemma, treats a heroine the player has
never met as already interested. It also makes the initial state indistinguishable from a
mid-game relationship for gates that only read `aff`.

V2 source status (inspection only): `data/config.json` has `initialAffection: 0`;
`GameState.defaults` uses it and `newGame` no longer contains the 70 override. The current probe
returns `{mira:0,yuki:0,rin:0}`. This is a source-level difference, not a run of the test suite.

## L-02 — Blind daily pull escalates Kaito without contact

V1 `GameState.stepSlot` contains an inline day-rollover block that iterates every non-lost
character and adds pull:

```js
// Three Seasons_ One Summer.html.pre_overhaul_bak:725 (single line, excerpted)
const p=Math.max(0,(pl[h]||0)+1+L+(att?0:1)-att); pl[h]=p;
if(p>=3&&!this.flag('rival_'+h)) this.setFlag('near_'+h,true);
if(p>=6&&!this.flag('rival_'+h)) this.setFlag('rival_'+h,true);
if(this.flag('rival_'+h)&&p>=5&&this.day>=4) A.add(h,-3,{kind:'decay'});
```

`att` is only `talkedToday[h]` / `giftedToday[h]`; nothing checks `met_<h>`. After 12 slot
advances (day 1 morning to day 4 night), the V1 probe prints:

```json
"afterDay4": {
  "day": 4,
  "slot": 3,
  "pull": { "mira": 6, "rin": 6, "yuki": 6 },
  "flags": {
    "near_mira": true, "rival_mira": true,
    "near_yuki": true, "rival_yuki": true,
    "near_rin": true,  "rival_rin": true
  }
}
```

Impact: Kaito reaches `rival_*` on all three heroines with zero player contact, and the same block
starts applying -3 affection per day from day 4. The player is punished for a relationship they
never started.

V2 source status (inspection only): `RivalManager.isEligible` requires `met_<h>` plus affection or
meaningful contact; `RivalManager.dailyTick` is called from `WorldTick.onNewDay`. The current probe
after the same 12 advances reports `rival_mira: false`, `rival_yuki: false`.

## L-03 — NTR event eligible for an unmet heroine on day 4

V1 NTR conditions contain no `met_*` and no affection threshold:

```json
"ntr_mira": ["flag.rival_mira","!flag.lost_mira","!flag.committed","slot == evening","day >= 4"]
```

With L-02 already true on day 4, the probe evaluates the same condition at evening:

```json
"ntrEligibleDay4": false,
"ntrEligibleEvening": true
```

The first value is false only because the probe was still at night; setting slot 2 makes the event
eligible for a heroine the player never met.

V2 source status (inspection only): `data/events/group.json` requires
`rival.<h>.phase == fractured`, `aff.<h> >= 35`, `flag.warned_rival_<h>`, and
`flag.romance_<h>`. The current baseline probe reports `ntrEligibleDay4: false`.

## L-04 — Day-14 dilemma fires for never-met heroines

V1 dilemma conditions check only day, slot, and affection:

```json
"group_dilemma_mira_yuki": ["day >= 14","slot == evening","aff.mira >= 30","aff.yuki >= 30"]
```

Because every heroine starts at 70 (L-01), the probe at day 14 evening reports:

```json
"dilemmaEligibleDay14": true
```

Impact: the player faces a two-heroine commitment dilemma without having spoken to either.

V2 source status (inspection only): current conditions add `flag.met_mira`, `flag.met_yuki`
(or the corresponding pair) alongside `aff >= 30`. The current baseline probe reports
`dilemmaEligibleDay14: false` because affection is 0 and no `met_*` flag is set.

## L-05 — No V1 save migration; V2 state is silently discarded

V1 declares `const VERSION = 1` (`SaveManager.js:1303`) and has no `migrateSave` function. Its
loader calls `GameState.deserialize(o.state)` directly (`SaveManager.js:1346`), and
`deserialize` copies only keys that exist in `defaults()` (`GameState.js:689`).

Feeding a V2-shaped state to the V1 loader produces:

```json
{
  "version": 2,
  "hasRelationship": false,
  "hasRival": false,
  "affection": { "mira": 55, "yuki": 20, "rin": 12 },
  "flags": { "met_mira": true }
}
```

`promises`, `rumors`, `memories`, and `meaningfulContact` are absent. The object keeps
`version: 2` while lacking every V2 structure, so a save written back by V1 is internally
inconsistent.

Impact: opening a V2 save in V1 loses trust/security/resentment, scars, Kaito phase, promises,
rumors, memories, and contact history. There is no warning and no backup.

V2 direction (inspection only): `SaveManager.migrateSave` exists, `version` becomes 2, and
`load` calls `migrateSave` before `deserialize` (`SaveManager.js:172-179`). Eleven V1 fixture
cases exist in `tests/fixtures/legacy_saves.json`; they were not executed here.

## L-06 — Only 12 endings, no consequence endings

V1 ending files: `endings/mira.json`, `endings/rin.json`, `endings/yuki.json`,
`endings/shared.json` (9 entries). Total 12. There is no damaged-bond, bittersweet-closure, or
self-inflicted-loss ending.

V2 has the same 12 plus `endings/consequences.json` with 3 entries, for 15. This is a content
difference, not proof that all 15 are reachable; reachability was not tested.

## L-07 — Minigame header contradicts implementation (documentation defect)

V1 header:

```js
// Three Seasons_ One Summer.html.pre_overhaul_bak:6832
 * MiniGames.js  —  three small games started by dialogue nodes
```

V1 implements five: race, quiz, piano, plus `MG.games.fishing` at line 7044 and
`MG.games.cooking` at line 7126. The same stale "three small games" header survives in
`js/game/MiniGames.js` in V2, where fishing and cooking are at lines 214 and 296. The comment is
wrong; the feature count is five.

## 4. Capability gaps (not defects)

These are absent features, not bugs. They matter because a V1→V2 comparison must not treat them
as regressions or as silently fixed behavior.

| Gap | V1 | V2 |
| --- | --- | --- |
| Trust / security / resentment | absent; only affection | `RelationshipManager`, `relationship_profiles.json` |
| Scars and ordered repair | absent | `MemoryManager`, 7 scar definitions |
| Promises and calendar conflicts | absent | `PromiseManager`, 8 templates |
| Autonomous rival phases/intel/warnings | absent; flag pressure only | `RivalManager`, 6 actions |
| Rumor network and debunking | absent | `RumorManager`, 3 templates, 8 edges |
| Persistent memories | absent | 14 memory records |
| NPC daily schedules | absent; ambient wandering only | 18 schedules |
| Maps | 7 | 11 (`cafe`, `city`, `riverside`, `shrine` added) |
| Consequence endings | absent | 3 added |
| Software first-person fallback | absent; Three.js required | `RenderFP.js` |

## 5. V2-only observations

These are not legacy defects. They were found while mapping V1 to V2 and should not be lost.

### V2-01 — `RelationshipManager` reads a nonexistent plural field

`js/core/RelationshipManager.js:121` and `:128` compute:

```js
const anyDating = Object.keys(gs.relationships || {})
  .some(other => other !== h && gs.relationships[other].status === 'dating');
```

The state field is `gs.relationship` (singular), created in `GameState.defaults` and
`RelationshipManager.get`. No `relationships` alias exists anywhere in `js/`. Therefore
`anyDating` is always false.

Probe: set Mira to `dating`, then transition Rin to `lost`:

```json
{
  "mira": "dating",
  "rin": "lost",
  "committedAfterRinLost": false,
  "romanceMira": true,
  "pluralFieldExists": false
}
```

Impact: losing or breaking one heroine clears the global `committed` flag even while another
heroine is still dating. `committed` gates multiple endings (`!flag.committed` in
`endings/shared.json` and `endings/consequences.json`) and NTR events, so a valid romance can be
routed into a no-commitment or loss ending. The status/flag divergence (`romance_mira: true` with
`committed: false`) is observable.

This is a V2-only defect. No fix is applied or assumed by this document.

### V2-02 — Stale minigame header persists

See L-07. The header still says "three small games" in `js/game/MiniGames.js`, while five are
implemented.

### V2-03 — `ExpressionPortraits.js` has no reader

`js/game/ExpressionPortraits.js:38` assigns `window.TS_EXPRESSION_SHEETS = SHEETS`. A search of
`js/` finds no consumer of `TS_EXPRESSION_SHEETS`; `index.html` contains only the defining
assignment. Treat this module's wiring as unverified, not as working integration.

## 6. Checked and not defects

- `pullcut_*` is not dead code in V1. `dialogue/group.json` writes it from `guard_*` and `ntr_*`
  effects; `GameState.stepSlot` reads and resets it. Counts: 15 string references in the V1
  bundle, 3 in the V2 bundle plus `RivalManager.recordMeaningfulContact`.
- V1 does implement all five minigames. Only the header comment is wrong.
- V1 `deserialize` is tolerant of missing fields: it falls back to defaults for absent keys.
  The defect is structural loss of unknown V2 keys, not a throw on partial data.
- `.bak` and `.pre_overhaul_bak` share 48 data keys, the same 27 module blocks after normalizing
  line endings, 12 endings, and 7 maps. Their only parsed-data difference is `strings/vi.json`
  (52,430 vs 245,729 serialized characters).
- V1 has no `RenderFP` module; that is a feature gap, not a broken reference.
- `tests/p0_reproduce_defects.test.js` asserts the V1 baseline (70 affection) while loading the
  current core, whose `newGame` starts at 0 by source inspection. Treat that file as a historical
  reproduction of the V1 defect, not as a passing V2 guard. It was not executed here.

## 7. Reproduction appendix

Save the following outside the repository, run it from the repository root, and invoke
`node legacy-probe.js "Three Seasons_ One Summer.html.pre_overhaul_bak"`. It prints the values
quoted in L-01 through L-05.

```js
const fs = require('fs');
const vm = require('vm');
const file = process.argv[2];
const html = fs.readFileSync(file, 'utf8');
const CORE = ['util','Strings','Conditions','DataStore','GameState','AffectionManager',
  'Effects','DialogueManager','EventManager','SaveManager','EndingManager','AudioManager','Flow'];

function block(name) {
  const marker = '/* js/core/' + name + '.js */';
  const i = html.indexOf(marker);
  return html.slice(i, html.indexOf('</script>', i));
}

function bundle() {
  const marker = 'window.TS_DATA = ';
  const i = html.indexOf(marker);
  let j = i + marker.length;
  while (html[j] !== '{') j++;
  let depth = 0, inStr = false, esc = false;
  const start = j;
  for (; j < html.length; j++) {
    const c = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c.charCodeAt(0) === 92) esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { j++; break; } }
  }
  return JSON.parse(html.slice(start, j));
}

const sandbox = {
  console, Math, Date, JSON, parseInt, parseFloat, isNaN, isFinite,
  Array, Object, String, Number, Boolean, RegExp,
  performance: { now: () => Date.now() },
  setTimeout: (fn) => fn(), clearTimeout: () => {}
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
sandbox.document = undefined;
vm.createContext(sandbox);
for (const name of CORE) vm.runInContext(block(name), sandbox);

const TS = sandbox.TS;
TS.Data.loadFiles(bundle());
TS.Strings.setLang('vi');
TS.Flow.init();
const GS = TS.GameState;
TS.Flow.newGame('Tester');
console.log('affection', GS.affection);

for (let d = 1; d <= 4; d++) {
  for (let s = 0; s < 4; s++) {
    if (d === 1 && s === 0) continue;
    TS.Flow._advance(1, []);
  }
}
console.log('day', GS.day, 'slot', GS.slot, 'pull', GS.knowledge.pull);
console.log('flags', {
  near_mira: GS.flag('near_mira'), rival_mira: GS.flag('rival_mira'),
  near_yuki: GS.flag('near_yuki'), rival_yuki: GS.flag('rival_yuki'),
  near_rin: GS.flag('near_rin'), rival_rin: GS.flag('rival_rin')
});
GS.slot = 2;
console.log('ntr evening eligible', TS.Conditions.check(
  ['flag.rival_mira','!flag.lost_mira','!flag.committed','slot == evening','day >= 4']));
GS.day = 14;
console.log('day14 dilemma eligible', TS.Conditions.check(
  ['day >= 14','slot == evening','aff.mira >= 30','aff.yuki >= 30']));

TS.GameState.deserialize({
  version: 2, day: 9, slot: 1, playerName: 'V2',
  affection: { mira: 55, yuki: 20, rin: 12 }, flags: { met_mira: true },
  relationship: { mira: { trust: 72, status: 'close' } },
  rival: { mira: { phase: 'courting' } },
  promises: { byId: {}, history: [] },
  rumors: { active: [], knownByPlayer: [], history: [] },
  memories: { recorded: [], scars: {} },
  meaningfulContact: { mira: { count: 1 } }
});
console.log('v2 state in v1', {
  version: TS.GameState.version,
  hasRelationship: !!TS.GameState.relationship,
  hasRival: !!TS.GameState.rival,
  promises: TS.GameState.promises
});
```

Observed output, condensed:

```text
affection { mira: 70, yuki: 70, rin: 70 }
day 4 slot 3 pull { mira: 6, rin: 6, yuki: 6 }
flags { near_mira: true, rival_mira: true, near_yuki: true,
        rival_yuki: true, near_rin: true, rival_rin: true }
ntr evening eligible true
day14 dilemma eligible true
v2 state in v1 { version: 2, hasRelationship: false, hasRival: false,
                promises: undefined }
```

Current V2 contrast probe (uses the project harness but not the test suite):

```js
const { createHarness } = require('./tests/harness.js');
const h = createHarness({ quiet: true });
const TS = h.TS;
const GS = h.startNewGame('Tester');
console.log('affection', GS.affection);
for (let d = 1; d <= 4; d++)
  for (let s = 0; s < 4; s++) { if (!(d === 1 && s === 0)) h.advanceSlot(); }
console.log('flags', { rival_mira: GS.flag('rival_mira'),
                       rival_yuki: GS.flag('rival_yuki') });
GS.slot = 2; GS.day = 14;
console.log('ntr', TS.Conditions.check(
  ['flag.rival_mira','!flag.lost_mira','!flag.committed','slot == evening','day >= 4']));
console.log('dilemma', TS.Conditions.check(
  ['day >= 14','slot == evening','aff.mira >= 30','aff.yuki >= 30']));
```

Observed output, condensed:

```text
affection { mira: 0, yuki: 0, rin: 0 }
flags { rival_mira: false, rival_yuki: false }
ntr false
dilemma false
```

V2-01 probe:

```js
const { createHarness } = require('./tests/harness.js');
const h = createHarness({ quiet: true });
const TS = h.TS, GS = h.startNewGame('Tester');
GS.setFlag('met_mira'); GS.setFlag('met_rin');
TS.RelationshipManager.transition('mira', 'dating', 'probe');
TS.RelationshipManager.recordContact('mira', { day: 1 });
TS.RelationshipManager.transition('rin', 'lost', 'probe');
console.log({ mira: GS.relationship.mira.status,
              rin: GS.relationship.rin.status,
              committed: GS.flag('committed'),
              romanceMira: GS.flag('romance_mira') });
```

Observed:

```text
{ mira: 'dating', rin: 'lost', committed: false, romanceMira: true }
```

## 8. Open issues that this pass did not resolve

- Whether V2 `migrateSave` reconstructs all 11 fixtures correctly. The fixtures exist; they were
  not executed.
- Whether one lost heroine clearing `committed` (V2-01) is the only consumer-visible effect of the
  plural-field typo. The probe confirms the flag divergence; downstream ending selection was not
  run.
- Whether all 15 V2 endings are reachable in a 30-day playthrough.
- Whether `ExpressionPortraits.js` is intentionally loaded without a consumer or is an incomplete
  integration.

## 9. Approved R00 repairs to V2 content references

These changes apply to the tracked V2 source at `b449855`, the Phase A parity target. The historical
V1 artifact is unchanged.

| Source | Repair | Evidence and impact |
| --- | --- | --- |
| `data/villagers.json`, Tanaka | `likes`: `tea` → `green_tea` | The gift list checks exact item IDs. `green_tea` is the standard tea sold by Ume; `paperback` remains liked. |
| `data/villagers.json`, Hotel Patron | `likes`: `dessert` → `fruit_tart`; remove `coffee` | Cooking already awards Fruit Tart, a giftable dessert. Coffee has no inventory item: the café's `order_coffee` hotspot does not award one. No item, vendor stock, or NPC placement was added. Neither Tanaka nor the patron is placed for world gifting in V2. |
| `data/endings/consequences.json`, `ending_damaged_bond_mira` | Remove the `rel.mira.has_scar.knee_pity` and `rel.mira.has_scar.kaito_doubt` alternatives | Neither ID is defined, aliased, or applied. The knee dialogue uses an existing pity tag; Kaito's `suggest_doubt` reduces trust without applying a scar. Adding scars would change relationship and repair mechanics. The ending still requires Mira's romance plus an unrepaired broken-promise scar (including its `clinic_abandonment` alias), resentment of at least 25, or trust below 40. Priority and epilogue are unchanged. |
| `data/dialogue/rival_mira.json`, `rival_warn_mira.a` | `lan` → `npc:Auntie Lan` | The dialogue renderer only displays NPC names with `npc:`. The warning now identifies Lan using the same label as her vendor scene. |
| `data/dialogue/rumors.json`, `rumor_rin_arcade_hear.{a,c1,c2,c3}` and `rumor_yuki_plagiarism_hear.{a,c2}` | `kenji` → `npc:Delivery Boy Kenji`; `patron` → `npc:Hotel Patron` | These lines now display the corresponding villager's name instead of a blank speaker label. Lines, choices, and effects are unchanged. |

Remaining localization warnings cover three `guard_*.qf.text` entries whose nodes no longer
exist, 43 villager lines with no display path, and nine `dia.lost_to_rival_*.{a,b,c}.text`
entries that current dialogue lookup does not read. The unused text and the three
lost-to-rival scenes' existing English fallback are preserved. The old validator's
unreachable-node warnings are also retained for comparison; its traversal does not follow
all dialogue edge types.

Run `node tools/content/validate.js` for the content report and
`node tools/content/validate.js --strict` to also fail on any content error that happened to be
in the warning baseline. Neither repair nor verification requires `--update-baseline`.
