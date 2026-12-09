# Save compatibility — V1 (legacy artifact) and V2 (current source)

Milestone R00.06. Everything below is derived from executed behaviour, not from reading intent:
the payloads in `tests/legacy/fixtures/` are the exact strings the legacy writers stored, and every
expectation was produced by loading them again. Where this document states a number, it came out of a run.

## Sources

| Role | Path | Version marker | Content records |
|---|---|---|---|
| V1 writer/reader (historical) | `Three Seasons_ One Summer.html.pre_overhaul_bak` | `SaveManager` `VERSION = 1`, `GameState` `version: 1` | 48 JSON records in the embedded `window.TS_DATA` |
| V2 writer/reader (current) | `js/core/SaveManager.js` + `js/core/GameState.js` | `SaveManager` `VERSION = 2`, `GameState` `defaults().version: 2` | 69 JSON files under `data/` |

- Historical artifact sha256 `a5e89196edf3e80129981b5439f716ee477126c39453c05647adcc463a602392`, 1,761,090 bytes. The generator pins this hash and size and refuses to run against any other file; it also cross-checks the two independent records listed under [Baseline access](#baseline-access).
- V2 `js/core/SaveManager.js` sha256 `7c0a20a503c300d785d93e5debdbebf8bd1677cd5c49f3e68649d8399316ff90`; `data/` aggregate `51860374140451dcc753ef562757d8af0b420be1aa136fe53b945423c6c5c510` (69 files).
- Ownership boundary: `tools/oracle/**` (R00.04) and `tools/migration/**` (R00.02) are not dependencies. The fixtures import nothing from them.

### Baseline access

The historical artifact is user-supplied input, not first-party source, so it is never opened as a page and
never written to. Fixture generation is gated:

| Gate | Behaviour |
|---|---|
| Whole-file pin | sha256 `a5e89196…2392` and 1,761,090 bytes; any other file aborts before parsing |
| Independent records | `reports/phase-a/r00/source-manifest.json` (`htmlArtifacts[]`) and `reports/phase-a/r00/evidence/browser/pre-overhaul-v1.json` (`artifact`, with byte-exact serve) must record the same hash and size; a disagreement aborts before any block runs |
| Block pinning | only `js/core/*` blocks in artifact order plus the DOM-free `js/game/Collect.js` are evaluated; their per-block hashes are committed in `sources.v1.baseline.executedBlocks` and re-checked on every later run |
| Token scan | the pinned blocks are scanned for `require(`, `process.`, `fetch(`, `XMLHttpRequest`, `WebSocket`, `document.cookie` and `import(` before evaluation |
| Sandbox | blocks run in a `vm` context with no `require`, `process`, `fetch`, `XMLHttpRequest`, `WebSocket`, `document`, `localStorage` or `navigator`; a probe asserts that from inside the context and generation fails if any is reachable |

The artifact is parsed, not executed as a document: script blocks are located with HTML `</script`
semantics, and `window.TS_DATA` is extracted with a bounded brace scanner and strict `JSON.parse`. The only
files written are `tests/legacy/fixtures/**`, `reports/phase-a/r00/fixture-manifest.json` and
`evidence/save/**`.

Residual surface, stated plainly: producing an actual V1 payload requires running the pinned `js/core/*`
code, so those blocks are executed. The gates above limit that to bytes that were reviewed and hashed, with
no host capability reachable; nothing else in the file is evaluated.

## Storage layout

Both versions use the same `localStorage` namespace, so they read and overwrite each other's slots:

| Item | Value |
|---|---|
| Key | `threeSeasons.save.` + slot |
| Manual slots | `1`, `2`, `3` (`Save.SLOTS`) |
| Autosave slot | `auto` (`Save.AUTO`), written from `Flow._advance` on a day rollover |
| Payload | `{ meta, state, flowLocation }` serialised with `JSON.stringify` |
| `flowLocation` | Always `null` in both versions: `Flow.snapshot()` returns `null`, so no save stores mid-dialogue or mid-minigame flow |

`Save.list()` returns four entries in the order `auto, 1, 2, 3`; an entry only reports `exists` when the
parsed payload has both `state` and `meta`. `JSON.parse` failure sets `corrupt: true` instead of throwing.

### Envelope

`meta` (written by `_meta()`, display and sort data only):

```json
{ "version": 1|2, "savedAt": <ms>, "name": "Alex", "day": 1, "slot": 0,
  "place": "<localised map name>", "hearts": [<Affection.hearts per heroine>] }
```

`meta.version` is the *writer's* version. Nothing validates it on load; `state.version` is what the V2
migration switch reads (`const v = state.version || 1`).

## State shape

V1 persists 26 fields (order as serialised):

```
version playerName day slot money stats affection flags inventory journal forecast location seen
eventLog talkCount talkedToday giftedToday outingLast friends npcChat collected photos knowledge
ending playSlots rngState
```

V2 persists the same 26 plus six psychology fields (32 total), added between `affection` and `flags`:

```
relationship rival promises rumors memories meaningfulContact
```

Notes:

- `forecast` is an array indexed by day, index 0 unused (a hole live, `null` in JSON), length `days + 1`.
- `photos` is an append-only array of `{id, day, slot, map, place, who, img}` with the thumbnail as a
  JPEG data URL, capped at 30 by `Photo.snap()`. Native capture keeps the legacy timestamp+index
  shape but advances the index until it is unique across the album, so deletion, recapture under a
  fixed clock and save/load cannot reuse a live id. No fixture contains a photo (see gaps).
- `collected` is `{itemId: {day, slot}}`; `knowledge` is `{schedule, bio, gifts}` plus `pull` once a day rolls over.
- V2 `relationship[h]` = `{trust, security, resentment, commitment, status, scars, lastMeaningfulContactDay, neglectDays, lastRepairedDay}`;
  `rival[h]` = `{phase, interest, influence, intel, strategy, lastActionDay, warningCount, warningDay, confrontationOutcome, daysInPhase}`.

## Reader behaviour

### V1 `GameState.deserialize(obj)`

- Iterates the keys of `defaults()` and copies `src[k]` when defined, else the default. Unknown keys are ignored at load.
- Then merges `stats`, `affection`, `knowledge`, `location` over the defaults (shallow `Object.assign`).
- Clamps `slot` to `0..3` and `day` to `>= 1`. Does **not** clamp `money` or stats.
- Rebuilds `forecast` when it is missing or shorter than 2 entries, using `rngState` as the seed.
- Recreates the RNG from `rngState` (`new TS.RNG(src.rngState || 1)`).
- Tolerates a non-object `state`: a string or number is treated as "no fields", and every default is used.

`Save.load(slot)` returns `false` without touching the running game when the payload is unparseable or
`state` is absent; a failed load never resets current progress.

### V2 `SaveManager.migrateSave(state)` then `GameState.deserialize`

`migrateSave` runs on every load, before `deserialize`:

- Always: `day = max(1, …)`, `slot = clamp(0..3)`, `money = max(0, …)`, stats `clamp(0..10)`, and
  `flags/inventory/journal/stats/affection` defaulted to empty containers. This clamping is a V2-only
  behaviour: a V1 payload with negative money or a stat above the cap is silently repaired on load.
  The native reader (`src/domain/save/codec.ts` via `decodeEnvelope`) keeps that V1 repair but rejects
  a *V2* payload whose present `money`, stats, `day` or `slot` would change during repair, because
  `SaveStore.save` validates the repaired copy and stores the original bytes. It also rejects a
  present container of the wrong type instead of replacing it. Missing sections still default.
- Only when `(state.version || 1) < 2`: set `version = 2`, create `promises {byId, history}`,
  `rumors {active, knownByPlayer, history}`, `memories {recorded, scars:{mira,yuki,rin}}`,
  `meaningfulContact {}`, and derive `relationship`/`rival` per heroine from legacy flags.
- Affection values are never rewritten by migration.
- Contradictory legacy flags are resolved in the legacy branch: `lost_<h>` deletes `romance_<h>` and forces
  `near_<h>`/`rival_<h>` true.

Derivation table, highest priority first (V1 flags → V2 state):

| Legacy flags | status | rival.phase | commitment | trust | security | resentment | other writes |
|---|---|---|---|---|---|---|---|
| `lost_<h>` | `lost` | `won` | `none` | 20 | 10 | 40 | `delete romance_<h>`, `near_<h>`=true, `rival_<h>`=true |
| `committed` + `romance_<h>` | `dating` | `withdrawn` | `exclusive` | 75 | 80 | 0 | `met_<h>`=true, `near_<h>`=false, `rival_<h>`=false |
| `romance_<h>` | `close` | `courting` | `none` | 65 | 65 | 0 | `met_<h>`=true |
| `rival_<h>` | `strained` | `threatening` | `none` | 35 | 30 | 30 | `met_<h>`=true, `near_<h>`=true |
| `near_<h>` | `close` | `courting` | `none` | 50 | 45 | 0 | `met_<h>`=true, `rival_<h>`=false |
| `met_<h>` | `acquaintance` | `dormant` | `none` | 50 | 50 | 0 | — |
| none | `unmet` | `dormant` | `none` | 50 | 50 | 0 | `near_<h>`/`rival_<h>`/`lost_<h>`/`romance_<h>` all false |

Rival numbers: `interest` = 100 won / 60 threatening / 35 courting / 0 withdrawn·dormant;
`influence` = 100 / 65 / 35 / 0; `warningCount` = 1 for threatening and won, else 0;
`warningDay` = current day only for threatening; `intel []`, `strategy 'none'`, `lastActionDay null`,
`confrontationOutcome null`, `daysInPhase 0`. Existing per-heroine `relationship`/`rival` objects are kept as-is.

`deserialize` then merges `relationship`/`rival`/`promises`/`rumors`/`memories`/`meaningfulContact` with
shallow `Object.assign`: a partially written per-heroine object replaces the whole default object rather
than being merged field by field.

## Verified compatibility matrix

Measured from `tests/legacy/fixtures/`; see `evidence/save/restore-verification.json` for the transcript.

| Payload | V1 `load()` | V1 `list()` | V2 `load()` | Notes |
|---|---|---|---|---|
| V1 fresh / midgame / rival / endgame | true | exists | true | state migrated to version 2; affection preserved |
| V1 payload re-saved after load | byte-identical | — | — | `resaveMatchesRaw: true` for all writer fixtures |
| V2 payload re-saved after load | — | — | byte-identical | `resaveMatchesRaw: true` for all V2 writer fixtures |
| `v1_variant_missing_fields` | true | exists | true | defaults fill missing fields; `rngState` falls back to 1 |
| `v1_variant_no_forecast` | true | exists | true | `forecast` rebuilt deterministically from `rngState` |
| `v1_variant_unknown_fields` | true | exists | true | unknown top-level keys dropped; unknown nested `affection.ghost` survives `serialize()` |
| `v1_variant_missing_meta` | true | **not listed** | true | `load` never reads `meta`; `list` requires it |
| `v1_variant_invalid_shape` | **true** (all defaults) | exists | **false** | V1 tolerates a string `state`; V2 `migrateSave` throws on the primitive and `load` refuses |
| `v1_variant_missing_state` | false, silent | not listed | false, silent | both refuse |
| `v1_variant_corrupt_json` | false + `load failed:` warning | `corrupt: true` | false + `load failed:` warning | warnings compared by prefix, not by host message text |

Consequences worth knowing:

- A save written by V2 and then opened in the V1 build is readable (V1 ignores the extra fields) but
  re-saving it from V1 **drops** `relationship/rival/promises/rumors/memories/meaningfulContact`. The
  shared key namespace makes that a real downgrade path.
- A V1 save that V1 accepted with defaulted state (invalid shape) is refused by V2. Refusal is the safer
  outcome, and it is pinned as an intentional difference rather than normalised away.
- `meta.place` is localised: the V1 artifact emits `"Your Room"`, V2 emits `"Phòng Của Bạn"` in `vi`.
  `meta` is display data; nothing parses it.
- V1 `newGame` hardcodes affection 70 for all heroines; V2 starts from `config.initialAffection` (absent → 0).
  The difference is visible in the fixtures' `meta.hearts` (3.5 vs 0) and belongs to gameplay, not save format.

## Fixture inventory

Writer fixtures carry `kind: "writer"`; variants carry `kind: "variant"` and `variantOf`; V2 read fixtures
carry `kind: "migration"` and `sourceFixture`. Each V1 fixture additionally stores
`expected.v2FromV1` — what the current V2 reader does with that exact payload.

| Fixture | Slot | Day/slot | Payload bytes | Purpose |
|---|---|---|---|---|
| `v1_fresh_slot1` | 1 | 1/0 | 908 | fresh game, seed 1234 |
| `v1_midgame_slot2` | 2 | 2/1 | 1810 | enter event + journal, gift, activity, 3 collectibles + set reward, day rollover |
| `v1_midgame_auto` | auto | 2/0 | 1786 | autosave written by that rollover, one state before the manual save |
| `v1_rival_slot3` | 3 | 6/1 | 1874 | `near_*`/`rival_*`/`lost_*` flags, `knowledge.pull` |
| `v1_endgame_slot1` | 1 | 30/2 | 4044 | `ending: "ending_nobody"` after resolving forced events to the finale |
| `v1_variant_missing_fields` | 1 | 1/0 | 534 | defaults path |
| `v1_variant_no_forecast` | 1 | 1/0 | 643 | forecast rebuild path |
| `v1_variant_unknown_fields` | 1 | 1/0 | 1008 | unknown field handling |
| `v1_variant_invalid_shape` | 1 | 1/0 | 171 | V1-tolerant / V2-rejected shape |
| `v1_variant_corrupt_json` | 1 | 1/0 | 868 | unparseable payload |
| `v1_variant_missing_state` | 1 | 1/0 | 147 | refused payload |
| `v1_variant_missing_meta` | 1 | 1/0 | 782 | load/list divergence |
| `v2_fresh_slot1` | 1 | 1/0 | 2107 | current writer |
| `v2_midgame_slot2` | 2 | 2/1 | 3536 | current writer, event + gift + activity + rollover |
| `v2_midgame_auto` | auto | 2/0 | 3431 | current autosave, one state before the manual save |
| `v2_rival_slot3` | 3 | 7/0 | 2166 | current rival state after idle days |
| `v2_migrated_v1_fresh` | 1 | 1/0 | 908 | V1 → V2 read of the fresh payload |
| `v2_migrated_v1_midgame` | 2 | 2/1 | 1810 | V1 → V2 read with journal/knowledge/collected |
| `v2_migrated_v1_rival` | 3 | 6/1 | 1874 | V1 → V2 read mapping rival flags onto `strained`/`threatening` |

Every fixture also stores `seed`, `playerName: "Test Player"`, `clock: "2026-01-01T00:00:00.000Z"`,
the action log that produced it, `raw` (exact stored string), `rawSha256`, `payloadSha256`, the restored
`state` and its key-sorted `stateSha256`.

## Not covered

- **Photo capture.** `Photo.snap()` needs `document.createElement('canvas').toDataURL()` and a live world
  frame. No DOM exists in the Node harness, and a fabricated data URL would be an invented payload, so no
  fixture contains a photo. Every fixture carries `photos: []`, which is the shape a save has before the
  first capture. A real capture belongs to the browser oracle (R00.04) or R02.
- **Mid-dialogue / mid-minigame saves.** `Flow.snapshot()` returns `null` in both versions, so saves are
  only ever written between dialogues. There is no such state to fixture.
- **Browser storage.** Fixtures use the in-memory storage adapter that `TS.Platform` falls back to when
  `localStorage` is unavailable. `localStorage` quota behaviour, private-mode failures and cross-tab
  overwrites are not exercised.
- **Legacy browser-only paths.** Actions are driven through `Flow` entry points (`setLocation`,
  `startEvent`, `startTalk`, `giveGift`, `doActivity`, `Collect.pickup`, `sleep`), not pointer input. They
  are synthetic setups, but the state they write comes from the legacy code itself, not from hand-edited JSON.
- **V1 save from a different artifact revision.** Only the pinned artifact above is accepted. The other
  HTML artifacts in the repository are build outputs and are not treated as save writers.

## Interface offered to the R00.04 oracle harness

`tests/legacy/generate-fixtures.cjs` exports its engines so the oracle can be diffed against them without
either harness importing the other's internals:

```js
const G = require('./tests/legacy/generate-fixtures.cjs');
const s = G.createLegacyV1Session();          // { TS, warnings(), read(slot), storageKey(slot), list() }
G.restoreV1(raw, slot);                       // { loadOk, warningPrefixes, list, state, stateSha256, resavedRawSha256, resaveMatchesRaw }
G.restoreV2(raw, slot);                       // same, plus version
G.loadLegacyArtifact();                       // parsed artifact + crossChecks + block hashes (runs the pin gates)
G.bootBlocks(G.loadLegacyArtifact());         // exactly the evaluated blocks, in order
G.sandboxAudit(context);                      // { reachable, types, probe }: no-host-API assertion from inside the context
G.assertBlockTokens(blocks);                  // throws on a host API token before evaluation
G.CLOCK_MS; G.HTML_SHA256; G.HTML_BYTES; G.SANDBOX_PROBE;
G.SOURCE_MANIFEST; G.BROWSER_EVIDENCE; G.V1_FIXTURES; G.V2_FIXTURES;
```

Contract: for the same seed and the same `Flow` actions, the V1 writer must emit the same raw string this
generator records. A difference means one boot path is wrong — the fixtures are the reference, because they
are regenerable from the artifact with `--check`. Fixtures intentionally do not import `tools/oracle/**`,
and neither harness may rewrite the historical artifact; the oracle's browser evidence is read only as the
independent byte-exact record of the baseline.

## Regenerate and verify

```bash
node tests/legacy/generate-fixtures.cjs            # rewrite fixtures, manifest, evidence
node tests/legacy/generate-fixtures.cjs --check     # compare tree with a fresh generation; writes nothing
node tests/legacy/save.test.cjs                    # 53 assertions over the committed fixtures
```

`--check` exits non-zero and lists the files when the committed fixtures no longer match what the writers
produce, and it never writes: the working tree, `evidence/` included, is left untouched. That is the review
gate: a diff in `expected.v1` means legacy restore behaviour changed, and a diff in `expected.v2FromV1` means
migration behaviour changed. Neither may be regenerated silently.

Determinism evidence lives in `evidence/save/repeatability.json` and is written only by the write run: it
generates the full artifact set twice in memory, records a sha256 per artifact, and refuses to write any file
when the two runs differ.

`tests/legacy/save.test.cjs` is not in `tests/run_all.js`; run it directly (the suite runner is unrelated
to R00 and rewrites `docs/BALANCE.md`).
