# ADR-005 — Deterministic simulation, frame-independent slot clock

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

Legacy `GameState.stepSlot()` advances morning/afternoon/evening/night; `Events.roll()` hashes
day/slot; `RNG` is Mulberry32 with persisted state; minigames and visual effects call
`Math.random()` unseeded. The render loop (`requestAnimationFrame`) and game time are currently
entangled, so frame rate can influence what players observe.

## Decision

Simulation is command-driven and deterministic. The slot clock advances only when a command (rest,
sleep, activity, settlement) advances it; rendering never advances time. Gameplay randomness comes
from an injected seeded `RandomSource` whose state is persisted (Mulberry32 semantics, including
`seed >>> 0 || 1` and draw order). Cosmetic randomness (particles, ambience, minigame presentation)
uses separate unseeded streams and must never consume the gameplay stream. Movement, if simulated,
uses a fixed step with clamped frame delta and bounded catch-up; interaction outcomes must not
depend on render FPS. Event rolls stay a pure day/slot hash, not the gameplay RNG, matching R00.

## Alternatives considered

- **Real-time slot clock tied to RAF**: simple, but reload/pause/tab-throttle changes outcomes and
  tests become timing-dependent. Rejected.
- **One shared RNG for gameplay and cosmetics**: convenient, but cosmetic draws shift event and
  forecast rolls; breaks reproducibility. Rejected.
- **Variable-step movement integration**: frame-dependent reachability. Rejected for gameplay
  collision; visual interpolation may still use RAF.

## Consequences

- Same seed + same command sequence yields the same snapshot, forecast and event rolls.
- Characterisation and parity tests can replay commands without a browser clock.
- Minigame timing needs a separate clock abstraction (fake clock in tests) and cannot mutate the
  gameplay RNG.

## Implementation

`application/ports` defines the random/clock ports; `domain` holds the pure RNG algorithm and
day/slot arithmetic. The legacy runtime remains the clock owner for the compatibility path until R02
migrates each slice. Exact port signatures are in `docs/COMMAND_CONTRACT.md`; this ADR does not
claim the legacy loop has been removed.

## Revisit trigger

Revisit if a gameplay feature needs real-time pressure (then define an explicit simulation clock
port), or if the persisted RNG contract must change for save compatibility.
