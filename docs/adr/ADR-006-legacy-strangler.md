# ADR-006 — Legacy strangler with a separate legacy renderer runtime

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

The published V2 build (`index.html`, 5.4 MB) is the playable reference. Its renderer is Three.js
r128 on a Canvas 2D stage with billboards and a large `window.TS` surface. Phase A must keep the game
playable while the core migrates, without bundling two renderers into every startup and without
rewriting gameplay in one step.

## Decision

Use a strangler migration: the legacy build and its renderer stay intact as a separate artifact;
the new shell loads a compatibility bridge that implements the `LegacyRuntime` port. In R01 the
bridge maps reads to the legacy snapshot and refuses command dispatch, because the embedded legacy
UI is the single writer; command delegation becomes the bridge's job slice by slice in R02. One
authoritative writer exists per playable mode. The
new entrypoint and the immutable legacy entrypoint are separate routes/artifacts; production
startup does not load both full renderers. A shadow simulation for comparison, if used, runs with
isolated state and no side effects. The legacy bridge is allowlisted, audited per direct mutation,
and scheduled for removal; it is not the new architecture.

## Alternatives considered

- **Big-bang rewrite of renderer + gameplay**: highest risk, no playable checkpoint. Rejected.
- **Two live runtimes in one page**: duplicate saves, timers, input and audio; hard to prove a single
  writer. Rejected.
- **Copy legacy modules into `domain/` and rename**: changes no dependency or ownership fact.
  Rejected.

## Consequences

- The game remains playable at every checkpoint; rollback is a separate artifact, not a git reset.
- Bridge writes must be classified `READ`, `COMMAND`, `VISUAL_ONLY`, `DEFERRED`; a read-only facade
  that silently drops writes is not acceptable.
- Bridge tests must fail if legacy UI mutates new core state directly.

## Implementation

`src/application/ports/runtime.ts` defines the `LegacyRuntime` port (`dispatch`, `snapshot`,
`subscribe`, `dispose`); the bridge lives under `presentation/legacy` and the bridge agent owns its
wiring. Legacy views, CSS, keyboard/touch handling and save writers are preserved; the new shell
uses the port. Status of each bridge path is recorded in `docs/COMMAND_CONTRACT.md`, not asserted
complete here.

## Revisit trigger

Revisit when a feature slice no longer needs legacy writes, when the bridge allowlist can shrink, or
when Phase B replaces the renderer and the legacy runtime becomes test-oracle only.
