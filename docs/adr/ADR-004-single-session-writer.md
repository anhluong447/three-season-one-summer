# ADR-004 — Single session writer and command transaction boundary

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

Legacy `Flow` mutates `TS.state`, DOM and timers from several places; a settlement (event end,
dialogue end, slot advance, ending) performs ordered side effects — complete journal, capture costs,
reset pending, teleport first, then advance slots, autosave, check forced event. Without one owner,
a bridge view and a new runtime can both write, duplicating saves, items or time.

## Decision

The game session is the sole owner of persistent state and session-local transient state. It is
created by a factory with injected ports (content, clock, gameplay RNG, optional cosmetic RNG,
storage, logger, photo capture, legacy runtime); there is no global singleton. All mutation goes
through a discriminated `GameCommand` dispatched to the session, which returns a `CommandResult`
with accepted/rejected status, reason, snapshot version and ordered domain events. Queries read an
immutable snapshot. Settlement is an explicit sequence owned by the application layer, not a side
effect of a view callback; duplicate or out-of-phase commands are rejected without consuming time
twice. Exactly one authoritative writer exists per playable mode; the compatibility bridge forwards
writes as commands and never mutates core state directly. Event-listener exceptions are recorded,
and no listener failure may silently drop a settled state change.

## Alternatives considered

- **Multiple mutable facades over shared state**: simple wiring, impossible to prove single-writer.
  Rejected.
- **Commands as fire-and-forget events**: loses rejection reasons and settlement ordering. Rejected.
- **Async settlement pipeline**: overlaps with save timing and invites race conditions without a
  durable queue. Rejected for R01; a synchronous boundary was chosen where legacy timing is sync.

## Consequences

- The same command sequence is replayable against a fake runtime in Node.
- UI can be rebuilt or bridged without a second state source.
- Commands rejected for phase/duplicate reasons must be observable, not silent; the legacy
  permissive behaviour is preserved where externally visible.

## Implementation

`src/domain/session/contracts.ts` owns `GameCommand`, `CommandResult` and `GameSnapshot`;
`src/application/session/createGame.ts` assembles the session with an injected `LegacyRuntime`; the
bridge implements the runtime port. Exact payloads and status codes are documented in
`docs/COMMAND_CONTRACT.md` and are checked against the source. R01 does not yet migrate every
legacy action; commands that still delegate to the runtime are marked as delegated, not as native.

## Revisit trigger

Revisit when a command needs asynchronous completion (network/IO), when settlement must survive a
reload mid-transaction, or when a second consumer (CLI, tests) needs to drive the session
concurrently — then define an explicit queue rather than sharing the writer.
