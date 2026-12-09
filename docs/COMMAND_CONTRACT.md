# Command Contract — session, commands, snapshots and runtime boundary

Status: R01 foundation. The source of truth is `src/domain/session/contracts.ts` and
`src/application/session/createGame.ts`; this document describes them. Where R01 does not yet
implement behaviour, it says so instead of implying delegation.

## 1. Ownership model

`createGame(options)` creates the single owned session in front of an injected `LegacyRuntime`.
Persistent state belongs to the runtime; the session serialises commands, enforces phases, and
publishes immutable snapshots. Views never mutate state.

```ts
interface CreateGameOptions {
  readonly runtime: LegacyRuntime;
  readonly sessionId?: string;                       // default: process-local "session-N"
  readonly onListenerError?: (diagnostic: SessionDiagnostic) => void;
}

interface GameSession {
  readonly sessionId: string;
  dispatch(command: GameCommand): CommandResult;
  getSnapshot(): GameSnapshot | null;
  subscribe(listener: SessionListener): () => void;
  diagnostics(): readonly SessionDiagnostic[];
  dispose(): void;
}
```

A runtime belongs to exactly one session. `createShell` (bootstrap) assembles
`iframe host -> legacy bridge -> session` plus the MVI store/view; the legacy iframe remains the
only gameplay writer in R01.

## 2. Commands

`GameCommand` is a closed discriminated union (all payloads readonly):

| type | payload | effect (when the runtime accepts) |
| --- | --- | --- |
| `start` | `playerName: string`, `seed: number` | begin a playthrough from title/ending |
| `load` | `slot: SaveSlot` | load `auto` \| `1` \| `2` \| `3` |
| `advanceDialogue` | none | advance the active dialogue |
| `choose` | `optionIndex: number` | pick a dialogue option |
| `talk` | `heroineId: string` | talk action |
| `gift` | `heroineId`, `itemId` | give an item |
| `outing` | `heroineId`, `outingId` | take an outing |
| `activity` | `activityId` | perform an activity |
| `buy` | `shopId`, `itemId` | purchase from a shop |
| `rest` | none | rest in place |
| `sleep` | none | sleep to next day |
| `enter` | `mapId`, `spawn` | map transition/teleport |
| `interact` | `target: {kind:'heroine'\|'villager'; id}` or `{kind:'hotspot'; hotspotId}` | interact with an entity |
| `minigameResult` | `tier: 0 \| 1 \| 2` | report a minigame outcome |
| `collectible` | `collectibleId` | collect an authored collectible |
| `photo` | none | capture a photo |
| `save` | `slot: SaveSlot` | persist to a save slot |

`SaveSlot` is the legacy vocabulary `'auto' | 1 | 2 | 3`; the boundary preserves it rather than
renaming slots.

## 3. Phases and acceptance

Session phases: `title`, `exploration`, `dialogue`, `minigame`, `settling`, `ending`.
`settling` is transient inside a runtime dispatch; the stable phase after dispatch is what the
session publishes.

| phase | accepted command types |
| --- | --- |
| none (no session yet) | `load` |
| `title` | `start`, `load` |
| `exploration` | `load`, `save`, `talk`, `gift`, `outing`, `activity`, `buy`, `rest`, `sleep`, `enter`, `interact`, `collectible`, `photo` |
| `dialogue` | `advanceDialogue`, `choose` |
| `minigame` | `minigameResult` |
| `settling` | none |
| `ending` | `start`, `load` |

`start` is accepted from `title`, `ending`, or before any session snapshot exists; from any other
phase it is `already-started`. Everything outside the table is rejected with `wrong-phase`,
`not-started`, or `ended`. Rejected commands do not call the runtime, do not increment the revision,
and emit no events/effects.

## 4. Result, events and effects

```ts
interface CommandResult {
  readonly status: 'accepted' | 'rejected';
  readonly reason: CommandRejectionCode | null;  // null when accepted
  readonly version: number;                       // session revision; unchanged on rejection
  readonly events: readonly GameEvent[];
  readonly effects: readonly ApplicationEffect[];
  readonly error: CommandError | null;            // detail for runtime/invalid-state failures
}
```

`version` starts at `1` when the runtime already exposes a valid snapshot at construction, otherwise
`0`; each accepted command increments it. `events` and `effects` are frozen copies supplied by the
runtime outcome, in emission order.

`GameEvent` facts: `sessionStarted`, `sessionLoaded`, `slotAdvanced` (day, slot, weather, newDay),
`eventStarted`, `dialogueStarted` (dialogueId, kind), `dialogueEnded`, `endingReached`,
`locationChanged`, `affectionChanged`, `moneyChanged`, `statChanged`, `itemChanged`,
`journalEntryAdded`, `promiseChanged`, `relationshipChanged`, `rivalPhaseChanged`,
`memoryRecorded`, `collectibleCollected`, `photoSaved`.

`ApplicationEffect` is deliberately narrow: `autosave` (`slot: 'auto'`) and `teleport` (mapId,
location). Effects are presentation follow-ups; they never mutate authoritative state.

`CommandRejectionCode` is a closed vocabulary: `not-started`, `already-started`, `wrong-phase`,
`ended`, `disposed`, `reentrant-dispatch`, `invalid-payload`, `invalid-option`, `unknown-heroine`,
`unknown-villager`, `unknown-item`, `unknown-activity`, `unknown-outing`, `unknown-shop`,
`unknown-map`, `unknown-hotspot`, `unknown-dialogue`, `unknown-event`, `unknown-collectible`,
`not-enough-money`, `no-such-item`, `already-gifted`, `not-present`, `minigame-pending`,
`runtime-error`, `invalid-state`, `save-failed`, `load-failed`.

## 5. Runtime port

`src/application/ports/runtime.ts` defines the synchronous boundary:

```ts
interface RuntimeSnapshot {
  readonly phase: SessionPhase;
  readonly state: GameStateData;
}

interface RuntimeCommandOutcome {
  readonly accepted: boolean;
  readonly reason: CommandRejectionCode | null;
  readonly events: readonly GameEvent[];
  readonly effects: readonly ApplicationEffect[];
}

interface LegacyRuntime {
  snapshot(): RuntimeSnapshot | null;
  dispatch(command: GameCommand): RuntimeCommandOutcome;
  subscribe(listener: (event: GameEvent) => void): () => void;
  dispose(): void;
}
```

Contract rules enforced by `createGame`:

- `dispatch` is synchronous; one call handles exactly one command. A rejected outcome must not
  mutate state or emit events. Events/effects for a command travel in its returned outcome, not
  through `subscribe`.
- A runtime that throws or returns an invalid outcome is converted into a rejected result
  (`runtime-error` or `invalid-state`) and recorded in `diagnostics()`; the last good snapshot is
  kept.
- On acceptance, `runtime.snapshot()` must return a valid snapshot; the session clones it, deep
  freezes it, tags it with `sessionId`, `revision` and `phase`, and publishes a `SessionUpdate`.
- `subscribe` is for out-of-band, non-mutating facts; they are published with `result: null` and a
  single-event list. `dispose` is called once and must tolerate later reads.

## 6. Snapshot

`GameSnapshot` = `GameStateData` (the persistent V2 shape) plus:

| field | meaning |
| --- | --- |
| `sessionId` | stable session identity |
| `revision` | accepted-command counter |
| `phase` | current session phase |

`GameStateData` mirrors the V2 save fields: `version`, `playerName`, `day`, `slot`, `money`,
`stats` (charm/intellect/fitness), `affection`, `relationship`, `rival`, `promises`, `rumors`,
`memories`, `meaningfulContact`, `flags`, `inventory`, `journal`, `forecast`, `location`
(`{map,x,y,dir}`), `seen`, `eventLog`, `talkCount`, `talkedToday`, `giftedToday`, `outingLast`,
`friends`, `npcChat`, `collected`, `photos`, `knowledge`, `ending`, `playSlots`, `rngState`.
Snapshots contain no DOM nodes, listeners, timers, renderer handles or closures; every nested
object/array is frozen, so consumers cannot edit gameplay by mutation.

## 7. Lifecycle and failure rules

- `disposed`: all later dispatches are rejected; `subscribe` returns a no-op; `getSnapshot()` is
  `null`; the runtime is disposed once and errors are recorded, not thrown.
- Re-entrant dispatch (a listener or runtime calling back into `dispatch`) is rejected with
  `reentrant-dispatch`.
- Listener exceptions are recorded in `diagnostics()` and passed to `onListenerError` if supplied;
  other listeners still run and the command result is unchanged.
- `diagnostics()` returns frozen copies of recorded `runtime-error` / `listener-error` entries.

## 8. R01 bridge reality

`src/presentation/legacy/LegacyRuntimeBridge.ts` implements both `LegacyRuntime` and the shell's
runtime control. In R01 the legacy artifact is the writer:

- `snapshot()` reads the live same-origin iframe (`GameState.serialize()` + `UI/DM` phase) and
  returns `null` before a playthrough starts or when the shape is malformed;
- `subscribe` mirrors legacy notices (`slotAdvanced`, `dialogueStarted`, `dialogueEnded`) and status;
- `dispatch` throws by design. Driving `Flow`/`DM` from outside while the legacy UI also drives
  them would create a second input writer. Through `createGame` this surfaces as a rejected result
  with `reason: 'runtime-error'` and the bridge's explanatory message; it is not command delegation.

Consequently `session.getSnapshot()` stays `null` in the R01 shell (no command is accepted), and the
shell's status mirror — not the session snapshot — reflects the running legacy game. Command
delegation and native migration per slice are R02 work.

## 9. Open items (not implemented here)

- Application ports beyond the runtime port (clock, random, content catalog, save repository,
  logger) are R01 interface targets; only the runtime port is exercised by the shell today.
- Native command execution, settlement ordering, autosave timing and V1 save import belong to R02;
  see ADR-004 and ADR-007.
- The bridge allowlist and legacy mutation audit are recorded by the bridge workstream; this
  document does not claim the legacy UI has been retired.
