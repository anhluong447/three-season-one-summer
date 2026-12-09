# ADR-003 — Dependency rule: ports in application, pure rules in domain

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

The legacy `Flow`, `World`, `Collect` and `MiniGames` modules mix rules, DOM, timers, storage and
rendering. The new foundation needs one direction of dependency so gameplay rules can be tested in
Node and reused by a future renderer.

## Decision

Dependencies point inward:

```text
bootstrap        -> presentation, data, infrastructure, application, domain
presentation     -> application (+ domain read types/rules)
data             -> application/ports, domain
infrastructure   -> application/ports, domain
application      -> domain
domain           -> domain only
```

Ports (content, clock, random, storage, logger, photo capture, legacy runtime) are owned by
`application/ports` and implemented by `data`/`infrastructure`/`presentation/legacy`. Domain has no
external runtime dependency and no platform globals. Application never imports a concrete adapter;
`bootstrap` is the only composition root. Enforcement is static: a dependency rule check over the
import graph plus a deliberately violating negative fixture that must fail. The bridge under
`presentation/legacy` needs no exception today (its imports already point inward); any future
exception must be recorded in `foundation/architecture-allowlist.json` with a reason and a removal
task, and an entry that matches nothing fails as stale.

## Alternatives considered

- **Ports in domain**: "pure" on paper, but domain would own I/O-shaped contracts it never calls.
  Rejected.
- **Concrete adapters imported directly by use cases**: fewer interfaces, but hides the platform and
  makes Node tests need browser shims. Rejected.
- **No automated enforcement**: boundaries decay silently; the legacy code is the proof. Rejected.

## Consequences

- Use cases receive injected ports; tests supply fakes, and production wires browser adapters once.
- Any adapter-to-adapter dependency needs an explicit direction (e.g. storage injected into a
  repository), never an import of a browser singleton.
- The negative architecture test is part of the gate; a zero-violation graph alone is not evidence
  that the rule works.

## Implementation

The rule is encoded in the foundation config/scripts under `foundation/` and exercised by
`tests/architecture/`. `presentation/legacy` plus test tooling are the only exceptions. If a source
file is added outside the allowed direction, typecheck and the architecture check must fail.

## Revisit trigger

Revisit when a new layer or external consumer is added, or when the legacy allowlist can be removed
after R02 parity.
