# Save migration and store — V1 compatibility, V2 envelope and bounded import

Status: R02.10. Pure codec and migration live under `src/domain/save/`; the storage-facing store lives
in `src/application/save/saveStore.ts`. The legacy writer stays the oracle for V1 payloads; the
fixtures under `tests/legacy/fixtures/` are the exact bytes it produced. Nothing here invents a new
on-disk state format: the envelope and `state` shape are the legacy V2 shape, and V1 states are
promoted by a verbatim port of `SaveManager.migrateSave`.

## 1. Namespaces

| Purpose | Key |
| --- | --- |
| New writes | `threeSeasons.renaissance.save.<slot>` |
| Legacy reads (read-only fallback) | `threeSeasons.save.<slot>` |
| Slots | `auto`, `1`, `2`, `3` |

The rename is deliberate: gameplay previously stored raw state through the legacy `Save` API. The new
store never writes the legacy prefix, so a downgraded page cannot mistake a promoted payload for a
legacy one. Reads fall back to the legacy key only when the new key is absent; `SaveLoadResult.legacy`
flags which namespace answered. Removal writes a tombstone to the native key and never deletes legacy bytes.

## 2. Envelope

```json
{
  "meta": { "version": 2, "savedAt": 1767225600000, "name": "Alex",
            "day": 3, "slot": 1, "place": "home", "hearts": [0, 1, 2] },
  "state": { "version": 2, "...": "GameState.serialize()" },
  "flowLocation": null
}
```

`flowLocation` is always `null`, matching the legacy writer. Metadata is display-only; the state is
authoritative. `hearts` is derived with the live affection rules at save time.

## 3. Decode and validation

`decodeEnvelope(text, {heroineIds, maxBytes?, maxDepth?})` is ordered and total:

| Step | Failure reason |
| --- | --- |
| `null` or empty | `empty` |
| Longer than `maxBytes` (default 2,000,000 UTF-16 units) | `too-large` |
| `JSON.parse` throws | `invalid-json` |
| Top level is not an object | `not-object` |
| Nesting deeper than `maxDepth` (default 32) | `too-deep` |
| A key is `__proto__`, `constructor` or `prototype` | `prototype-key` |
| `state` missing or not an object | `missing-state` |
| `meta` present but not an object | `invalid-meta` |
| `state.version` present but not a finite number or numeric string | `invalid-shape` |
| `state.version` greater than 2 | `future-version` |
| A `version >= 2` state has a present-but-invalid field | `invalid-shape` |
| A `version >= 2` `day`/`slot`/`money`/`stats.*`/`affection.*`/`inventory.*`/`playSlots`/`rngState` or the relationship trust/security/resentment would change during migration repair | `invalid-shape` |
| A present V1 or V2 container is the wrong type (`stats`/`flags`/`inventory`/`affection`/the ledgers must be objects; `journal`/`photos` must be arrays) | `invalid-shape` |
| A V1 `day`/`slot`/`money`/`stats.*` is a typed value, not a number or numeric string | `invalid-shape` |
| A V1 supplied flag value is not a boolean, finite number or string | `invalid-shape` |
| A promise `slots` value is not an array of at most four distinct `morning`/`afternoon`/`evening`/`night` names | `invalid-shape` |
| A supplied psychology record lacks a member its service or the snapshot clone reads | `invalid-shape` |
| Migration returns null or throws | `invalid-shape` |
| The migrated state still has a present-but-invalid field | `invalid-shape` |

No `eval`, `Function` or prototype-bearing merge is used, and migration never calls `Number()` on a
non-primitive: a hostile `{"toString":1,"valueOf":1}` field is rejected as a typed value before any
coercion hook could run. V2 fields are validated on the encoded state *before* migration, so a
malformed V2 `day: "3"` is rejected instead of being clamped to `1`. Numeric gameplay fields are
bounded to what the rule services can produce: `day` is an integer in `1..31` (`config.days` = 30
plus the terminal day), `money` `0..1e9`, stats integers `0..10`, affection integers `0..100`,
inventory counts integers `0..999`, `playSlots` `0..124`, `rngState` a 32-bit integer, and a
relationship's trust/security/resentment integers `0..100`. A **V2** value that migration
would rewrite (`money < 0`, `day < 1`, a non-integer or out-of-range `slot`, a stat outside `0..10`)
is rejected too, because `SaveStore.save` validates the decoded copy and stores the caller's bytes:
accepting the repaired form would persist a payload that never loads unrepaired. V1 keeps the shipped
tolerance for numeric strings (`"4"` → `4`) and the shipped repair of out-of-range scalars, as its
fixtures pin. A V1 supplied flag value must be a boolean, finite number or string before promotion
runs: promotion deletes `romance_*` on `lost_*` and overwrites `near_*`/`rival_*`/`met_*`, so a
malformed value would otherwise be discarded before validation could see it. A promise `slots`
array is bounded to the closed slot vocabulary and at most one entry per slot: deadline settlement
takes its maximum, so an unbounded or unknown list would throw or miss on the wrong slot. **Missing** fields stay accepted because `GameState.deserialize` defaults them exactly
like the legacy codec; that split is pinned by the partial/missing-field fixtures. Present containers
of the wrong type are rejected instead of being replaced by `{}`/`[]`, for both versions. A supplied
`relationship[heroine]` must carry every scalar member and its `scars` array, because `deserialize`
copies that record wholesale instead of default-filling its members; `rival`, `rumor`, `promise`,
`memory` and `meaningfulContact` records likewise carry the members their managers compute on
(`rival.influence`/`daysInPhase`, a rumor's `expiresDay`/`heardBy`/`believedBy`, a promise's status
and effect arrays), since a partially supplied record yields NaN arithmetic or a thrown `slice`/`push`.
`knowledge.gifts` keeps a legacy bare numeric level (`{mira: 2}`) verbatim and otherwise requires a
map of item → scalar level.

## 4. V1 → V2 migration

`migrateSaveState(raw, {heroineIds})` mutates and returns the state, like the source:

1. Coerce `day` (≥1), `slot` (0–3), `money` (≥0), `flags`, `inventory`, `journal`, `stats`
   (`charm`/`intellect`/`fitness` clamped 0–10) and `affection`. Coercion reads numbers and numeric
   strings only; typed values are rejected by the codec before this step.
2. If `version >= 2`, stop; `promoted: false`.
3. Set `version = 2` and default `relationship`, `rival`, `promises`, `rumors`, `memories` and
   `meaningfulContact`.
4. For each heroine, promote flags to a relationship status in source order:
   `lost_*` (wins over everything) → `committed && romance_*` → `romance_*` → `rival_*` →
   `near_*` → `met_*` → default. `lost_*` deletes `romance_*`; the default branch clears
   `near_*`, `rival_*`, `lost_*`, `romance_*`.
5. Create missing relationship records and rival records with the source's phase/interest/influence
   mapping and warning counters. Existing records are never overwritten.

The migration never invents heroines beyond `heroineIds` (fallback `mira`, `yuki`, `rin`).

## 5. Store operations

`SaveStore` takes a `StoragePort` (`getItem`/`setItem`/`removeItem`), `heroineIds`, optional
`maxBytes`/`maxDepth`, and an optional `validateState` callback. The store never reads the content
catalog itself: `HeadlessGame` passes the engine's `validateLoadedState` probe, which rejects unknown
maps (`unknown-map`) and blocked destination tiles (`blocked-location`) exactly as
`applyLoadedState` would.

| Method | Behavior |
| --- | --- |
| `save(slot, state, meta)` | encode; reject oversized or unencodable; re-decode and validate exactly like `load`; one `setItem`; typed failure on storage exceptions |
| `load(slot)` | new key first, then legacy; decode and validate; returns `{state, meta, promoted, legacy}` |
| `list()` | fixed slot order; `{slot, exists, meta?, legacy?, corrupt?}`; payloads `load` would reject are `corrupt`, not thrown |
| `remove(slot)` | atomically replace the native key with a tombstone; return typed quota/denied failures |
| `exportPayload(slot)` | returns the visible raw string or `null`; tombstones hide legacy fallback |
| `exportLegacyPayload(slot)` | explicitly reads the untouched legacy copy, including hidden slots |
| `importPayload(payload)` | bounded decode and validation, including the caller's `validateState`; returns state, never writes |

Writes are single-key and atomic from the caller's perspective: there is no partial multi-key update,
and the payload is validated before it touches storage. A state the matching `load` would reject can
never replace a valid save, so a malformed live state (for example `photos: 1`) fails `save` and the
previous bytes stay in place. A quota or security exception becomes a typed `{ok: false, reason}`; the
UI never sees a thrown storage error.

Known differences, deliberate:

- A V1 save loaded through the new store is promoted **in memory**; the promoted form is persisted
  only on the next explicit save. The legacy page would have rewritten it on load. This avoids a write
  during read and keeps the legacy namespace untouched.
- A deleted slot stays hidden until a native save replaces its tombstone. The legacy page and explicit
  legacy export still access the original bytes. A failed tombstone write leaves the previous slot intact.
- The new prefix means a legacy page and the new page do not share slots; this is the intended
  cutover boundary, not an accidental incompatibility.

## 6. Evidence

- `tests/application/r02/save.test.ts` (34 tests): every committed V1 fixture loads, migrates and
  normalizes identically to the oracle; corrupt/truncated/wrong-shape payloads are rejected with the
  documented reason; V2 round-trip; load does not mutate stored bytes; slots, autosave and RNG state;
  quota/denied storage; import bounds, prototype keys and future versions; export/import idempotence;
  hostile typed numeric fields in both namespaces; malformed V2 fields rejected before coercion;
  inconsistent V2 values rejected with the previous bytes intact; malformed V1 containers rejected
  while absent ones keep their defaults; gameplay numeric bounds rejected with the exact inclusive
  bounds accepted; unbounded/unknown/duplicate promise slots rejected; a malformed V1 supplied flag
  rejected before promotion deletes or overwrites it; incomplete relationship, rival, rumor and gift
  knowledge
  rejection; the legacy partial gift level preserved; failed saves keeping the previous bytes;
  catalog-consistent list/load/import/save for unknown maps and blocked tiles; and a fractional
  persisted tile recovering to an authored spawn that `walkable` then accepts.
- `npm run test:legacy` retains the 62 save-compatibility checks, including the historical V1 baseline
  and the damaged-payload matrix.
- Types: `src/domain/save/codec.ts`, `src/domain/save/migrate.ts`, `src/application/save/saveStore.ts`.
