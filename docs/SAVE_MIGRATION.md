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
legacy one. Reads fall back to the legacy key when the new key is absent; `SaveLoadResult.legacy` flags
which namespace answered. Removal clears both keys for the slot.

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
| `state.version` greater than 2 | `future-version` |
| Migration returns null | `invalid-shape` |

No `eval`, `Function` or prototype-bearing merge is used. `isLoadableState` then rejects
present-but-invalid `location.map/x/y`, `day < 1` and `slot` outside `0..3`; **missing** fields are
accepted because `GameState.deserialize` defaults them exactly like the legacy codec. That split is
pinned by the partial/missing-field fixtures.

## 4. V1 → V2 migration

`migrateSaveState(raw, {heroineIds})` mutates and returns the state, like the source:

1. Coerce `day` (≥1), `slot` (0–3), `money` (≥0), `flags`, `inventory`, `journal`, `stats`
   (`charm`/`intellect`/`fitness` clamped 0–10) and `affection`.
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

`SaveStore` takes a `StoragePort` (`getItem`/`setItem`/`removeItem`), `heroineIds`, and optional
`maxBytes`/`maxDepth`.

| Method | Behavior |
| --- | --- |
| `save(slot, state, meta)` | encode; reject oversized; re-decode to validate; one `setItem`; typed failure on storage exceptions |
| `load(slot)` | new key first, then legacy; decode; `isLoadableState`; returns `{state, meta, promoted, legacy}` |
| `list()` | fixed slot order; `{slot, exists, meta?, legacy?, corrupt?}`; corrupt payloads are reported, not thrown |
| `remove(slot)` | deletes both namespaces; storage failures are swallowed and surface via `list`/`hasAny` |
| `exportPayload(slot)` | returns the raw string from either namespace, or `null` |
| `importPayload(payload)` | bounded decode + `isLoadableState`; returns state, never writes |

Writes are single-key and atomic from the caller's perspective: there is no partial multi-key update,
and the payload is validated before it touches storage. A quota or security exception becomes a typed
`{ok: false, reason}`; the UI never sees a thrown storage error.

Known differences, deliberate:

- A V1 save loaded through the new store is promoted **in memory**; the promoted form is persisted
  only on the next explicit save. The legacy page would have rewritten it on load. This avoids a write
  during read and keeps the legacy namespace untouched.
- `remove` also deletes the legacy key. The legacy UI could not remove a slot without rewriting it.
- The new prefix means a legacy page and the new page do not share slots; this is the intended
  cutover boundary, not an accidental incompatibility.

## 6. Evidence

- `tests/application/r02/save.test.ts` (8 tests): every committed V1 fixture loads, migrates and
  normalizes identically to the oracle; corrupt/truncated/wrong-shape payloads are rejected with the
  documented reason; V2 round-trip; load does not mutate stored bytes; slots, autosave and RNG state;
  quota/denied storage; import bounds, prototype keys and future versions; export/import idempotence.
- `npm run test:legacy` retains the 62 save-compatibility checks, including the historical V1 baseline
  and the damaged-payload matrix.
- Types: `src/domain/save/codec.ts`, `src/domain/save/migrate.ts`, `src/application/save/saveStore.ts`.
