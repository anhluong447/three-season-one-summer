# ADR-009 — MVI UI; render state excluded from the global store

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

Legacy UI (`UI.js`, `Screens.js`) reads and mutates `TS.state` directly and mixes DOM, dialogue,
HUD and modal flags with renderer state. The plan forbids a React migration and requires preserving
existing views until Phase B.

## Decision

Use Model–View–Intent: DOM input produces typed intents; a controller/dispatcher sends commands and
queries; the session returns an immutable snapshot plus ordered events; a mapper derives a small
typed view state; plain DOM renders it. The view state contains screen, selected menu item,
dialogue text/options, HUD, modal, hints and notifications. It never contains per-frame vertices,
particles, transforms or renderer handles. Views never write authoritative state; they dispatch.
Existing CSS, layout, keyboard and touch behaviour are preserved; no visual redesign in Phase A.

## Alternatives considered

- **React/state-library migration**: rewrites views and CSS for no gameplay benefit. Rejected.
- **Direct DOM event handlers calling domain rules**: skips the command boundary and splits the
  writer. Rejected.
- **Put renderer objects in the store**: snapshot cloning breaks, and UI events gain a path to
  mutate simulation. Rejected.

## Consequences

- Frame rendering can be replaced by Phase B without changing UI state or command shapes.
- Every UI update is traceable to a snapshot version and its events.
- Legacy views stay through the bridge until their slices migrate; this ADR does not claim they are
  already MVI.

## Implementation

The new shell's controller and view-state mapper are under `presentation/game`; the typed intent
store and DOM adapter under `presentation/ui`. The legacy bridge facade is under
`presentation/legacy` (see ADR-006). Renderer-facing code remains a facade in Phase A.

## Revisit trigger

Revisit if view complexity outgrows plain DOM, or when Phase B introduces a renderer that needs
per-frame UI overlays; those still stay out of the persistent store.
