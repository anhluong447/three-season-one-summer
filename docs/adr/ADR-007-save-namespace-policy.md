# ADR-007 — Save compatibility and storage namespace policy

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

R00 captured the real save behaviour: legacy writers use the `threeSeasons.save.` namespace with
slots `auto`, `1`, `2`, `3`; payload is `{meta, state, flowLocation}` where `flowLocation` is always
`null`; V1 saves (historical HTML artifact) and the current V2 source share the namespace and can
overwrite each other; the V2 reader migrates `state.version` 1 to 2 and is tolerant of missing or
extra fields. Losing a player's save is a safety defect, not a parity difference.

## Decision

- **Read compatibility:** the new save codec reads historical V1 payloads through a versioned
  migration path and preserves unknown fields where feasible. It does not tighten validation into
  rejection for shapes the legacy reader accepted, unless the owner approves a documented safety
  hardening.
- **Write isolation:** the new runtime writes only to its own versioned namespace and envelope; it
  never rewrites or deletes `threeSeasons.save.*` keys implicitly. Importing an old save is an
  explicit, observable operation that leaves the source payload intact until the user removes it.
- **Unchanged legacy path:** while the compatibility bridge owns play, the legacy `SaveManager` stays
  the writer, so existing slots behave exactly as before. No dual writer and no duplicate autosave.
- **Versioning:** envelope version is explicit; migrations are pure functions with fixtures from
  `tests/legacy/fixtures/`. A golden update requires legacy evidence, not merely new output.

The exact new namespace string and envelope fields are fixed with the R02.10 codec implementation;
this ADR deliberately does not invent a literal that the code does not yet use.

## Alternatives considered

- **Reuse `threeSeasons.save.*` for the new format**: would overwrite or confuse existing saves and
  make rollback destructive. Rejected.
- **Rewrite legacy saves in place on first load**: irreversible and violates preservation. Rejected.
- **Strict schema rejection (Zod-only, no tolerance)**: would drop saves the legacy reader accepted;
  allowed only as a reviewed safety hardening. Rejected as default.

## Consequences

- Existing players keep their saves; rollback to the legacy build remains possible.
- Tests must cover V1, V2, partial, corrupt and foreign-key payloads without mutating user storage.
- A later explicit migration UI/command is needed to move saves into the new namespace.

## Implementation

R00 fixtures and `docs/SAVE_COMPATIBILITY.md` are the reference. R01 does not add a new save writer;
the bridge delegates to the legacy runtime. R02.10 owns codec, namespace and migration. Until then,
this policy is a decision, not a claim that the new codec exists.

## Revisit trigger

Revisit when the new codec is implemented (pin the literal namespace and envelope), when a V2→new
migration is offered, or when save encryption/size limits change the payload.
