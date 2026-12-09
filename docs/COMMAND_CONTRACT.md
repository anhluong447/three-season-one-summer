# Command Contract — session, commands, snapshots and runtime boundary

Status: R01 foundation; the A1-1 native command/query contract is complete on the session, runtime
and facade. The source of truth is
`src/domain/session/contracts.ts`, `src/application/session/createGame.ts` and
`src/application/ports/runtime.ts`; this document describes them. Where a slice is not composed by
the shell yet, it says so instead of implying delegation.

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
  projection(): RuntimeProjection | null;            // transient dialogue/world/minigame view
  saveList(): readonly SaveListEntry[];               // read-only auto/1/2/3 listing
  latestSave(): SaveListEntry | null;                 // Continue target (newest savedAt)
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
| `continueGame` | none | load the newest existing save by `meta.savedAt` (the legacy Continue rule) |
| `returnToTitle` | none | abort dialogue/minigame without settlement, freeze the world, keep state and saves |
| `advanceDialogue` | none | advance the active line |
| `choose` | `optionIndex: number` | pick a dialogue option |
| `talk` | `heroineId: string` | talk to a heroine present on the current map |
| `gift` | `heroineId`, `itemId` | give an item to a heroine present on the current map |
| `outing` | `heroineId`, `outingId` | take an outing the authored menu enables (slot, condition, money, cooldown) |
| `event` | `heroineId`, `eventId` | start an authored heroine-menu special event that is currently available |
| `npcChat` | `villagerId` | chat with a villager present on the current map (authored line; friendship once per slot) |
| `npcGift` | `villagerId`, `itemId` | give an item to a present villager (once per day, authored like/dislike) |
| `npcFavor` | `villagerId`, `action: 'ask' \| 'deliver'` | ask about, or deliver, the villager's authored favor |
| `npcGossip` | `villagerId` | take one authored, level-gated gossip entry |
| `activity` | `activityId` | perform an activity the authored menu enables (slot, condition, money) |
| `buy` | `shopId`, `itemId` | purchase from a shop |
| `rest` | none | rest in place (one slot) |
| `sleep` | none | sleep to next day, only from evening or night |
| `enter` | `mapId`, `spawn` | cross an authored transition on the current map (matching target, arrival spawn and open condition) |
| `move` | `dt: number`, `direction: GridDirection \| null` | one grid frame |
| `moveFirstPerson` | `dt`, `forward`, `backward`, `strafeLeft`, `strafeRight`, `run: boolean`, `yawDelta: number` | one continuous first-person frame; the machine owns speed, collision and tile sync |
| `setFirstPerson` | `active: boolean` | switch the movement/camera model without advancing the clock |
| `interact` | `target: {kind:'heroine'\|'villager'; id}` or `{kind:'hotspot'; hotspotId}` | interact with exactly the current focus: open its typed authored menu, or run the authored hotspot look |
| `attendAppointment` | `promiseId: string` | attend an accepted promise whose day/slot/target event and place are due now |
| `minigameInput` | optional `value: number`, `at: number` | press the active authored machine (quiz option index, piano lane 0-3); a race measures its own reaction time and ignores `at` |
| `minigameTick` | `dt: number` (seconds) | advance the active machine clock |
| `minigameSkip` | none | end the active machine with its own neutral skip result |
| `collectible` | `collectibleId` | collect an authored collectible on the current map **within its pickup radius** |
| `photo` | none | capture a photo |
| `removePhoto` | `photoId: string` | delete one album photo by id |
| `save` | `slot: SaveSlot` | persist to a save slot |

`SaveSlot` is the legacy vocabulary `'auto' | 1 | 2 | 3`; the boundary preserves it rather than
renaming slots.

## 3. Phases and acceptance

Session phases: `title`, `exploration`, `dialogue`, `minigame`, `settling`, `ending`.
`settling` is transient inside a runtime dispatch; the stable phase after dispatch is what the
session publishes. Every exported phase list and every `PHASE_COMMAND_ALLOWLIST` row is frozen; a
consumer that mutates one gets a `TypeError`, so the contract cannot drift at runtime.

| phase | accepted command types |
| --- | --- |
| none (no session yet) | `load`, `continueGame` |
| `title` | `start`, `load`, `continueGame` |
| `exploration` | `load`, `save`, `returnToTitle`, `talk`, `gift`, `outing`, `event`, `npcChat`, `npcGift`, `npcFavor`, `npcGossip`, `activity`, `buy`, `rest`, `sleep`, `enter`, `move`, `moveFirstPerson`, `setFirstPerson`, `interact`, `attendAppointment`, `collectible`, `photo`, `removePhoto` |
| `dialogue` | `advanceDialogue`, `choose`, `returnToTitle` |
| `minigame` | `minigameInput`, `minigameTick`, `minigameSkip`, `returnToTitle` |
| `settling` | none |
| `ending` | `start`, `load`, `continueGame`, `returnToTitle` |

`start` is accepted from `title`, `ending`, or before any session snapshot exists; from any other
phase it is `already-started`. Everything outside the table is rejected with `wrong-phase`,
`not-started`, or `ended`. Phase rejections do not call the runtime, do not increment the revision,
and emit no events/effects.

A runtime validates a command's payload before it writes. A malformed command object (not a plain
object, or an unknown `type`) is `invalid-payload` without dereferencing a field or throwing.
Rejections cover unknown identifiers and out-of-vocabulary values: `unknown-heroine`,
`unknown-villager`, `unknown-item`, `unknown-activity`, `unknown-outing`, `unknown-shop`,
`unknown-map`, `unknown-hotspot`, `unknown-promise`, `unknown-collectible`, `unknown-photo`,
`invalid-option` (a disabled or missing choice), `invalid-payload` (non-string ids, a non-finite
seed, a negative frame duration or tick, a bad slot, a non-finite minigame value, a non-boolean
first-person flag), `not-due` (an accepted promise whose day or slot is not now), `not-present` (a
heroine who is not on the current map, or an interaction target or collectible the current map does
not expose, including an interaction target that is not the actual current focus, or a visible
collectible outside the legacy pickup radius), `invalid-payload` for an out-of-range quiz option or
piano lane, and `unreachable-map` (no open authored transition from the current map matches the
target and arrival spawn; a spawned map outside the authored topology cannot be entered). An
interaction with
the exact focus runs its authored consequence: heroine/villager focus opens that actor's menu, a
hotspot with entries opens its menu, a hotspot with text/effects runs the authored look, and inert
signage with no text, effects or entries is refused with `invalid-state`. The menu is a typed fact
(`menuOpened`) and a projection (`projection().world.menu`): every option names a real command
(`talk`, `gift`, `outing`, `event`, `npcChat`, `npcGift`, `npcFavor`, `npcGossip`, `activity`, `buy`,
`rest`, `sleep`, `attendAppointment`), a save picker, or an explicit deferred reason. A command
rejected by this validation consumes no randomness, changes no state and writes no save slot; the
session keeps the previous snapshot object and revision. A rejected command also keeps the authored
menu it was opened from; only the next accepted command closes it. `EngineRuntime` enforces this for
every command before it touches the engine, and mirrors the same phase allowlist so a retained
runtime reference cannot bypass the session's phase authority.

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
`0`; each accepted command increments it. `events` and `effects` are deep-copied and deeply frozen
before publication, in emission order; a listener can never mutate a fact another listener sees.
The `CommandResult` object and the `SessionUpdate` envelope (`snapshot`/`result`/`events`) are frozen
too, and the runtime's own outcome object is frozen. `MinigameResult` and the per-game view are
deeply frozen. A run-time consumer that mutates any of them gets a `TypeError` and no gameplay
change.

`GameEvent` facts: `sessionStarted`, `sessionLoaded`, `returnedToTitle`, `slotAdvanced` (day, slot,
weather, newDay), `eventStarted`, `dialogueStarted` (dialogueId, kind), `dialogueEnded`,
`endingReached`, `locationChanged`, `affectionChanged`, `moneyChanged`, `statChanged`,
`itemChanged`, `journalEntryAdded`, `promiseChanged`, `relationshipChanged`, `rivalPhaseChanged`,
`memoryRecorded`, `collectibleCollected`, `menuOpened` (typed `InteractionMenu` with authored,
command-bearing options), `photoSaved`, `photoRemoved`.

`ApplicationEffect` is deliberately narrow: `autosave` (`slot: 'auto'`) and `teleport` (mapId,
location). Effects are presentation follow-ups; they never mutate authoritative state.

`CommandRejectionCode` is a closed vocabulary: `not-started`, `already-started`, `wrong-phase`,
`ended`, `disposed`, `reentrant-dispatch`, `invalid-payload`, `invalid-option`, `unknown-heroine`,
`unknown-villager`, `unknown-item`, `unknown-activity`, `unknown-outing`, `unknown-shop`,
`unknown-map`, `unreachable-map`, `unknown-hotspot`, `unknown-dialogue`, `unknown-event`,
`unknown-promise`, `not-due`, `unknown-collectible`, `unknown-photo`, `already-collected`,
`not-enough-money`, `no-such-item`, `already-gifted`, `not-present`, `runtime-error`,
`invalid-state`, `save-failed`, `load-failed`.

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
  /** Optional transient view; absent on the R01 legacy bridge. */
  projection?(): RuntimeProjection | null;
  /** Optional read-only save listing and Continue target. */
  listSaves?(): readonly SaveListEntry[];
  latestSave?(): SaveListEntry | null;
  subscribe(listener: (event: GameEvent) => void): () => void;
  dispose(): void;
}
```

`RuntimeProjection` is the read-only transient view the session exposes as
`projection()` (null before start, after dispose, on the title screen, or when the runtime has no
projection surface):

```ts
interface RuntimeProjection {
  readonly dialogue: DialogueProjection | null;   // id, kind, heroine, nodeId, view
  readonly world: WorldProjection;                // mapId, location, firstPerson, fp, frozen, focus, menu
  readonly minigame: MinigameProjection | null;   // game, state, finished, frozen per-game view
}
```

`WorldProjection.fp` carries the continuous camera (`x`, `z`, `yaw`, `pitch`) only while
`firstPerson` is true; yaw and pitch are presentation-owned and never persisted.

The runtime must build a fresh, deeply frozen projection; it must never alias live engine objects,
so a view cannot edit gameplay through it. `EngineRuntime` reports the authored dialogue view, the
world focus (heroine/villager/hotspot), the authored interaction menu opened by the last accepted
`interact`, and the active machine's frozen per-game view (round/timer/reaction for race, question/
options/remaining for quiz, notes/combo for piano, cast/marker/zone for fishing, step/marker/zone
for cooking). The authored machine is created when
the accepted command enters its dialogue node; creation commits once, so an unbuildable machine
settles the node neutrally inside the same accepted command and a `minigame` phase never lacks a
machine. `minigameInput`, `minigameTick` and `minigameSkip`
drive it, and only the machine's own result supplies the tier and rewards. There is no command that
submits an arbitrary tier. A race measures its reaction from its own frame clock, so a caller cannot
submit a faster split, settles at its own deadline when one frame crosses GO and the reaction
window, and its produced result can never be replaced by skip; an out-of-range quiz answer or piano
lane rejects with `invalid-payload` before the machine is touched.

Contract rules enforced by `createGame`:

- `dispatch` is synchronous; one call handles exactly one command. A rejected outcome must not
  mutate state, consume randomness, write storage or emit events. Events/effects for a command
  travel in its returned outcome, not through `subscribe`.
- A runtime that throws or returns an invalid outcome is converted into a rejected result
  (`runtime-error` or `invalid-state`) and recorded in `diagnostics()`; the last good snapshot is
  kept.
- On acceptance, `runtime.snapshot()` must return a valid snapshot; the session installs it before
  any listener runs, then publishes a `SessionUpdate` with the frozen copy tagged with `sessionId`,
  `revision` and `phase`.
- `subscribe` is for out-of-band, non-mutating facts; they are published with `result: null` and a
  single-event list. Command events are never repeated through it, so an observer sees each fact
  once. `dispose` is called once and must tolerate later reads.
- `returnToTitle` is the one accepted command that publishes no snapshot: the session keeps its
  revision counter, sets `phase: 'title'` and publishes `snapshot: null` with `returnedToTitle`. The
  runtime keeps the playthrough and save slots, so `start`, `load` or `continueGame` may follow.
- `saveList()` and `latestSave()` are read-only queries; they never increment the revision, never
  dispatch and return deeply frozen entries. They are empty/null when the runtime has no store.
- A malformed command (not a plain object, or an unknown `type`) is `invalid-payload` before any
  field is read; it is the same rejection at the session and at `EngineRuntime`.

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

- `disposed`: all later dispatches are rejected; `subscribe` returns a no-op; `getSnapshot()` and
  `projection()` are `null`; the runtime is disposed once and errors are recorded, not thrown.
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
- `projection()` is not implemented: the legacy bridge is a read-only mirror, so
  `session.projection()` is `null` in the R01 shell;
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
- `EngineRuntime` (`src/application/game/engineRuntime.ts`) implements this contract over the
  native engine, including Continue/save listing, return-to-title, first-person input and
  appointment attendance, but `createShell` still composes `LegacyRuntimeBridge`. Native
  composition, production save UI and browser quota paths remain uncomposed; see ADR-004 and
  ADR-007 and `docs/LEGACY_BRIDGE.md` §9.
- The native runtime has no out-of-band facts today: every fact travels in a command outcome, so
  its `subscribe` never notifies and cannot duplicate the session record.
- The bridge allowlist and legacy mutation audit are recorded by the bridge workstream; this
  document does not claim the legacy UI has been retired.
