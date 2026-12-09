# ADR-001 — Modular monolith, not a monorepo

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

The game is one browser product with one release cadence. The legacy source (`js/core` + `js/game`)
is a set of IIFE modules sharing a `window.TS` namespace, which makes ownership and dependency
direction invisible. The Phase A plan calls for Clean Architecture layering without package explosion.

## Decision

Build a modular monolith: one deployable browser game, one TypeScript toolchain, layers
(`domain`, `application`, `data`, `presentation`, `infrastructure`, `bootstrap`) and feature-oriented
folders inside them. Reproduce the layer boundary with static checks, not with separately published
packages. The new TypeScript project lives in `foundation/` with its own manifest and build output;
the root CommonJS manifest and legacy build (`tools/build.js`) are left as they are.

## Alternatives considered

- **npm workspace monorepo** (one package per layer): real package boundaries, but nine packages for
  one game, duplicated configs, and version churn for no independent consumer. Rejected.
- **Keep the `window.TS` module namespace** and just reorganize files: no import violations to test,
  global mutable state remains the architecture. Rejected.
- **Separate service/backend**: no server-side requirement; adds deployment and state duplication.
  Rejected.

## Consequences

- Boundaries are enforced by lint/dependency rules and architecture tests, which can drift unless a
  negative fixture keeps them honest (see ADR-003).
- The browser bundle is simpler and has no runtime module resolution across packages.
- One build graph; preview/asset tooling can still be a separate CLI entry in the same project.

## Implementation

Target layout is `src/{domain,application,data,presentation,infrastructure,bootstrap}` and
`foundation/` for the isolated toolchain and its build outputs. Exact files are listed in
`docs/ARCHITECTURE.md`; the source tree is authoritative once created.

## Revisit trigger

Revisit if the asset pipeline or preview harness needs an independent release cadence, a second
consumer (editor, server) appears, or a layer must be versioned separately.
