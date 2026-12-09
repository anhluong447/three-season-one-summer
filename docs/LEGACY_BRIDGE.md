# Legacy Bridge — compatibility facade, audited surface and migration status

Status: R01 plus R02.11 plus A1-1. The active shell bridge is
`src/presentation/legacy/LegacyRuntimeBridge.ts`, wired by `src/bootstrap/createShell.ts` against
`src/application/ports/runtime.ts`. A1-1 hardens the two uncomposed pieces:
`src/application/game/engineRuntime.ts` (the native `RuntimePort`) and
`src/presentation/legacy/uiBridge.ts` (the MVI facade). Sections 1–8 describe the R01 bridge;
section 9 records exactly what the native pieces now guarantee and what remains before the legacy UI
can be retired.

## 1. Shape

```
web/index.html
  └─ src/main.ts
       └─ createShell                       (bootstrap, the only composition root)
            ├─ createIframeHost             (infrastructure: iframe + readiness + reload + focus)
            ├─ createLegacyRuntimeBridge    (presentation/legacy: LegacyRuntime + ShellRuntimeControl)
            ├─ createGame                   (application: owned session, dispatcher)
            ├─ createShellController        (presentation/game: intent → model)
            └─ createStore + createShellView (presentation/ui: MVI store and DOM view)
```

The legacy artifact is a separate same-origin route (`/legacy/artifact.html`), composed from the
approved source by `foundation/web/tools/build-legacy-artifact.mjs`. It is not bundled into the shell
chunk. The shell mirrors its state; it does not drive it.

## 2. Audited legacy surface

`src/presentation/legacy/legacySurface.ts` declares only the members the bridge touches, validates
each at runtime (`isLegacyReady`, `readLegacySurface`), and returns `null` for a malformed or
half-booted artifact instead of throwing inside a getter.

| Member | Access | Purpose |
| --- | --- | --- |
| `window.TS` | guard | proves the legacy namespace exists and every declared member is present |
| `TS.GameState.serialize()` | READ | the V2 state payload; validated by `readGameState` before use |
| `TS.GameState.day`, `.slot`, `.location`, `.ending`, `.weather(day)` | READ | status mirror and `slotAdvanced` facts |
| `TS.GameState.events.on('reset' \| 'slot', …)` | subscribe | playthrough start and slot boundary |
| `TS.DM.active`, `.view`, `.session` | READ | dialogue/minigame phase |
| `TS.DM.events.on('view' \| 'end', …)` | subscribe | dialogue start/end facts |
| `TS.UI.mode`, `TS.UI.root` | READ | title/game/ending screen |
| `TS.Data.maps`, `TS.Data.t(record, 'name')` | READ | localized place label |
| `TS.Strings.get('ui.slot.*')` | READ | localized slot label |
| `TS.Save`, `TS.Game`, `TS.Screens`, `TS.Flow` | presence only | proof the boot completed; never called by the bridge |

No gameplay rule is copied into `src/`. Access uses `Reflect.get` plus predicates so a changed
artifact fails visibly (`null` / boot-failure diagnostic) rather than silently returning a wrong
shape.

## 3. Coverage matrix

Categories are the R01.07 vocabulary. `READ` is mirrored; `COMMAND` is the intended native path;
`VISUAL_ONLY` stays in the iframe forever; `DEFERRED` is a legacy write that must move in R02.

| Legacy module / member | Category | R01 treatment | R02 target |
| --- | --- | --- | --- |
| `GameState.serialize` | READ | snapshot source, validated and cloned by the session | stays a read, replaced by the native session as writer |
| `GameState.events` (`reset`, `slot`) | READ | mirrored as `sessionStarted`/`slotAdvanced` | native domain events |
| `DM.active/view/session/events` | READ | phase + `dialogueStarted`/`dialogueEnded` | dialogue state machine in `domain/dialogue` |
| `UI.mode`, `UI.root` | READ | status mirror | view state |
| `Data.maps`, `Data.t`, `Strings.get` | READ | labels only | content catalog + localization |
| `Flow` input handling (`js/core/Flow.js`) | DEFERRED | iframe owns input | R02.07 engine + R02.11 `move`; not composed |
| `World` movement/collision (`js/game/World.js`) | DEFERRED | iframe owns writes | R02.08 `GridWorld`; `move`/`enter`/`interact`; not composed |
| `Living` NPC state (`js/game/Living.js`) | DEFERRED | iframe owns writes | villager rules + session state; not composed |
| `Collect` collectibles/photos (`js/game/Collect.js`) | DEFERRED | iframe owns writes | R02.09 `CollectService`; `collectible`/`photo`; capture port; not composed |
| `MiniGames` results (`js/game/MiniGames.js`) | DEFERRED | iframe owns writes | R02.09 pure machines driven by `minigameInput`/`minigameTick`/`minigameSkip`; presentation play remains legacy |
| `Screens`, `UI` menus (`js/game/Screens.js`, `js/game/UI.js`) | VISUAL_ONLY | untouched | same views under MVI |
| `Audio` cues (`js/core/AudioManager.js`) | VISUAL_ONLY | untouched | audio port, same cues |
| `Render3D`/`RenderFP`/`FX`/`Art`/`Anime`/`Models` | VISUAL_ONLY | untouched | Phase B renderer |
| `Affection/Rival/Promise/Rumor/Memory/Relationship/Ending/Event` managers | DEFERRED | iframe owns writes | pure rules + settlement in R02 |
| `SaveManager` V2 codec (`js/core/SaveManager.js`) | DEFERRED | iframe owns storage | R02.10 codec/store + `save`/`load`; new namespace, not composed |
| `WorldTick`, `NPCScheduleManager` | DEFERRED | iframe owns writes | slot clock command, schedule rules |

Every write in the active shell is still `DEFERRED`: the iframe remains the only authoritative
writer. The R02 targets in the table are implemented and differentially tested, but
`createShell.ts` does not compose `EngineRuntime` or `createLegacyUiBridge` yet, so no second path can
write. Section 9 states the cutover that would change this.

## 4. Why dispatch is refused

`createLegacyRuntimeBridge().dispatch()` always throws
`"<type>: Legacy gameplay commands are owned by the embedded UI in R01. …"`. Driving `Flow`/`DM`
from outside while the embedded UI also drives them would create two input writers and a
half-migrated settlement path (duplicate saves, inventory increments, timers, audio). Through
`createGame`, the throw becomes a rejected `CommandResult` with `reason: 'runtime-error'` and the
message above; the session keeps its last snapshot and records a diagnostic. That is a documented
refusal, not command delegation, and it is why `session.getSnapshot()` stays `null` in the R01 shell.

Consequences, stated so nobody reads them as success:

- The shell's status bar (bridge mirror) reflects the running game; the session snapshot does not.
- No gameplay query returns migrated data yet.
- `tests/application/createGame.test.ts` proves the *contract* against `FakeRuntime`; it does not
  prove legacy delegation.

## 5. One writer, no duplicates

- The bridge has no setter, no `Save`/`Game`/`Screens` call, and no path that mutates `TS`.
- The session clones and deep-freezes every snapshot (`domain/session/immutability.ts`); consumers
  cannot edit gameplay by mutation, and the bridge never hands a mutable core object to views.
- Status polling (`statusPollMs`, default 750 ms) and `visibilitychange` only re-read the iframe.
- `reload` unbinds subscriptions, clears the poll, replaces the iframe document, re-binds and
  re-focuses. It does not replay commands or re-run saves.
- Teardown order is controller → session → view → store, and the iframe host is disposed by the
  bridge; listeners, intervals, `visibilitychange` and legacy emitter subscriptions are released.

## 6. Lifecycle and failure rules

| Event | Behavior |
| --- | --- |
| iframe not same-origin / not HTTP(S) | `createIframeHost` throws before any game code runs |
| legacy boot fails | `readBootFailure` surfaces the artifact's own failure text; the controller moves the shell to its `error` phase with that message |
| artifact shape changes | guards return `null`; bridge reports a diagnostic instead of dereferencing |
| listener throws | recorded, other listeners continue; command result unchanged |
| dispose while booting | `disposed` flag suppresses late binding and focus |
| stale async continuation | controller generation counter rejects it |

## 7. Evidence and tests

- `tests/application/createGame.test.ts` — ordering, phase gates, snapshot immutability/isolation,
  port failures, listener failures, lifecycle cleanup, save/load commands (23 tests).
- `foundation/tests/presentation/store.test.ts` — subscription order, unsubscribe during update,
  listener isolation, dispose (6 tests).
- `foundation/tests/presentation/legacyBridge.test.ts` — snapshot/status mapping, slot and dialogue
  events, dispatch refusal with no legacy mutator called, subscription release on dispose and reload,
  legacy boot-failure text (9 tests, fake host + fake `window.TS`; no browser).
- `foundation/tests/presentation/shellController.test.ts` — boot/ready/error phases, status gating,
  stale-boot generation after reload, dispose stopping the runtime and later events (6 tests).
- `tests/integration/browser-shell.cjs` (`npm run test:e2e`) — 20 real-Chrome checks:
  artifact bytes vs manifest, approved data aggregate, boot inside the frame, same-origin and focus,
  status mirror at title → exploration, keys reaching only the focused iframe, shell chrome writing
  no storage, legacy `Save` as the only gameplay writer, reload creating a fresh runtime without
  duplicate saves, playthrough survival across reload, no external requests, no page errors.
  Evidence: `reports/phase-a/r01/bridge/browser-shell.{json,md}` and `shell-exploration.png`.
- `reports/phase-a/r01/bridge/browser-shell.json` is regenerated by that command, not hand-edited.

## 8. R02 requirements to enable commands

1. A native writer per slice: domain rules + application settlement, compared against the R00 oracle
   for the same command sequence.
2. `dispatch()` delegates only for migrated command types; unmigrated ones keep the explicit refusal.
3. Snapshot ownership moves to the native session; the bridge becomes read-only or is removed.
4. A test that fails if a legacy view mutates native state directly, and a check that no second RAF
   loop, save, timer or audio path exists.
5. Migration ledger row per path (`reports/phase-a/r02/migration-ledger.json`), with the legacy range,
   new owner, adapter and known differences.

## 9. R02.11 native runtime and MVI facade

Two modules exist and are tested; neither is composed by the shell.

### Native runtime (`src/application/game/engineRuntime.ts`)

`EngineRuntime` implements the R01 `RuntimePort` over one `HeadlessGame`. It is the intended
replacement for `LegacyRuntimeBridge`:

- The session remains the only dispatcher; the runtime translates accepted `GameCommand`s into
  `HeadlessGame` commands and returns `RuntimeCommandOutcome` with ordered facts and presentation
  effects (autosave, teleport).
- The game is an ECMAScript private field (`#game`). No accessor, reflection path or projection
  returns the mutable `HeadlessGame`; views read the session snapshot or `session.projection()`.
- Payloads are validated before the engine is touched: ids, save slots, minigame values/ticks,
  frame duration/direction, first-person flags and interaction targets. A malformed command object
  (not a plain object or an unknown `type`) is `invalid-payload` before any field is read. Such
  rejections consume no randomness, change no state and write no save slot; the session keeps its
  snapshot object and revision, and an authored menu stays open until the next accepted command.
- The runtime mirrors the shared phase allowlist (`PHASE_COMMAND_ALLOWLIST`). A caller that retains
  the runtime port cannot bypass session phase authority: an activity during the intro, a save
  during dialogue or a move during a minigame is `wrong-phase` before any engine call.
- Authored topology and content are the only sources of authority: `enter` is accepted only for an
  open transition on the current map whose `to` and arrival `spawn` match the request (otherwise
  `unreachable-map`), `collectible` only for a visible, uncollected item authored on the current map
  **and inside the legacy pickup radius** (otherwise `not-present`), `interact` only for exactly the
  current focus (otherwise `not-present`), `talk`/`gift` and the `npc*` commands only for an actor
  present on the map, `outing` and `activity` only when the authored menu gate (slot, condition,
  money, cooldown) is open, `event` only for an available authored menu special of that heroine, and
  `sleep` only once the day is late enough to sleep. `advanceDialogue` requires an active line view.
- `interact` routes the focused target's authored consequence: a heroine/villager opens a typed
  authored menu, a hotspot with `entries` opens its menu, a hotspot with `text`/`effects` runs the
  authored look, and inert signage (no text, effects or entries) is `invalid-state` instead of a
  no-op acceptance. The menu is published as a `menuOpened` fact and as
  `projection().world.menu`; each option carries a real command (`talk`, `gift`, `outing`, `event`,
  `npcChat`, `npcGift`, `npcFavor`, `npcGossip`, `activity`, `buy`, `rest`, `sleep`,
  `attendAppointment`) or a save picker. The menu closes on the next accepted command, so a rejected
  command never removes the picker the player is using.
- Phase derivation: `title` before start, `ending` when `state.ending` is set, `minigame` when the
  engine machine or a dialogue minigame view is active, `dialogue` while the dialogue is active,
  otherwise `exploration`. `GridWorld.enter` clears focus, and the engine recomputes it after
  occupancy sync, so a previous map's focus never survives a map entry.
- `move` is accepted only in exploration; modal phases reject it with `reason: 'wrong-phase'`
  (the facade adds `'modal'` for its own legacy action). `setFirstPerson` and `moveFirstPerson`
  carry the continuous camera: held keys, run and a presentation-measured yaw delta; the projection
  exposes the live `fp` position/yaw/pitch while first-person mode is active.
- `continueGame` loads the newest existing save by `meta.savedAt`; `listSaves`/`latestSave` expose
  the read-only listing the save and title screens need. `returnToTitle` aborts an active dialogue
  or machine without settlement, freezes the world and keeps in-memory state plus save slots; the
  session publishes `phase: 'title'` with no snapshot and a `returnedToTitle` fact.
- `attendAppointment` validates the accepted promise, its due day/slot, its authored target event
  and place, and reports `unknown-promise`/`not-due` instead of moving the player. The heroine menu
  lists each accepted promise's appointment with an enabled flag and localized reason.
- The accepted command that enters an authored minigame node instantiates its machine from
  `domain/minigames`; `minigameInput`, `minigameTick` and `minigameSkip` drive it and the machine
  supplies the tier, score and rewards exactly once. No command accepts a presentation-chosen tier.
  Machine creation commits once: an unbuildable machine settles its node neutrally inside the same
  accepted command, so a `minigame` phase never holds a null machine. A quiz index or piano lane the
  machine cannot consume rejects as `invalid-payload` before the machine is touched; a race measures
  its own reaction time, settles at its deadline when a frame crosses it, and a produced result can
  never be replaced by skip; skip is the legacy neutral tier.
- Every machine exposes a fresh, deeply frozen `view()` (race timer/reaction, quiz question and
  options, piano notes/combo, fishing cast/marker/zone, cooking step/marker/zone); the projection
  includes it and frozen results.
- Published events and effects are deep-copied and deeply frozen before observers run. The
  `CommandResult` and `SessionUpdate` envelopes are frozen as well.
- `removePhoto` is a command: it validates the photo id, deletes one album record, returns a
  `photoRemoved` fact and advances the revision. Unknown ids reject with `unknown-photo`. Photo ids
  use a counter persisted in `flags.photoSeq`, so a deleted id is never reused after deletion or
  save/load.
- Loaded state is checked by `isContractState` (a predicate, not a double cast) before it is applied.
- It owns no second snapshot cache, no RAF loop and no storage write outside `SaveStore`. Its
  `subscribe` never re-publishes command facts, so an observer cannot receive a duplicate event
  before the session installs the new snapshot.
- `projection()` returns a fresh, deeply frozen view of the authored dialogue (id, kind, heroine,
  nodeId, view), the world (map, location, focus, firstPerson, frozen, opened menu) and any active
  minigame with its frozen per-game view.

### MVI facade (`src/presentation/legacy/uiBridge.ts`)

`createLegacyUiBridge({session})` classifies every legacy action once in `LEGACY_ACTIONS`:

| Class | Meaning | Examples |
| --- | --- | --- |
| `READ` | snapshot/projection only; never dispatches | `save.list`, `hud.read`, `map.read` |
| `COMMAND` | one session command | `title.newGame`, `title.continue`, `title.toTitle`, `save.write`, `world.move`, `world.fpMove`, `world.fpMode`, `world.appointment`, `world.enter`, `world.interact`, `world.photo`, `album.remove`, `dialogue.choose`, `minigame.press/tick/skip`, `talk.start`, `event.start`, `gift.give`, `outing.start`, `villager.chat/gift/favor/gossip`, `shop.buy`, `collectible.pickup` |
| `VISUAL_ONLY` | local UI state | phone open/close, language/audio/gfx settings, toasts |
| `DEFERRED` | refused, with a reason | `save.remove` (store operation), unknown actions |

Rules enforced by the facade:

- `world.move` becomes `GameCommand {type:'move', dt, direction}`; it is refused with `reason: 'modal'`
  outside exploration. `world.fpMove` and `world.fpMode` become `moveFirstPerson` and
  `setFirstPerson` with strictly typed booleans/numbers; a non-boolean flag, negative/NaN `dt` or
  non-finite `yawDelta` is `invalid-payload`.
- `title.continue` and `title.toTitle` become `continueGame` and `returnToTitle`; `save.list` stays
  `READ` and the actual listing is returned by `bridge.saveList()` (frozen `auto`/`1`/`2`/`3`
  entries with metadata), so a native title/save screen has a real read model. `world.appointment`
  becomes `attendAppointment`.
- A payload that is not a plain object (`null`, an array, a scalar) is refused as
  `invalid-payload` before any field is dereferenced.
- `world.interact` accepts `{kind:'heroine', heroineId}`, `{kind:'villager', villagerId}` or
  `{kind:'hotspot', hotspotId}`; the session requires that target to be the actual current focus,
  opens its typed authored menu (or runs the authored look) and exposes the menu through
  `viewState().menu`. Distant targets are `not-present`.
- `minigame.press`, `minigame.tick` and `minigame.skip` become `minigameInput`, `minigameTick` and
  `minigameSkip`; an invalid quiz answer or piano lane reaches the session and is refused there.
- `villager.chat/gift/favor/gossip` and `event.start` become their typed commands; the authored
  menus expose the same commands directly, so a native view can dispatch the option it was given.
- `dialogue.minigameResult` is `DEFERRED`: the native machine owns the tier, so the facade cannot
  translate an arbitrary presentation tier into a command.
- `album.remove` becomes `{type:'removePhoto', photoId}`; deletion travels through the session, so
  it carries a revision and a typed `photoRemoved` event instead of a side channel.
- `viewState()` reads the real projection: the active dialogue id/kind/node/view, the world map,
  location, focus and opened authored menu, and the minigame state with its per-game view. It no
  longer reports placeholder dialogue data.
- Snapshots and projections delivered to subscribers are frozen; the facade never exposes mutable
  engine state.
- `connect()` binds one session subscription and is idempotent; `dispose()` releases it and makes later
  dispatches return `DEFERRED/'disposed'`.
- `save.remove`, `exportSave` and `importSave` are store operations and stay outside the closed
  command contract.

### Evidence and remaining cutover

`tests/application/r02/engineRuntime.test.ts` (33 tests): private ownership (a compile-time member
check plus reflection checks) and frozen projections, actual dialogue/world/minigame projection,
the reachable exploration command chain (move, authored entry, far-target rejection, buy, gift, talk
with a choice, outing, activity into the authored minigame, rest, sleep), rejection purity (state,
revision, RNG and storage unchanged for every rejected command, including malformed command
objects), duplicate start protection, one update per command with no duplicate facts through
`subscribe`, snapshot installed before listeners and re-entrant rejection, authored-transition and
map-local collectible authority, `removePhoto` revision/event/rejection, save/load revision and
failed-load purity, dispose behavior, save listing/Continue, return-to-title without settlement,
first-person input and camera projection, appointment validation, and menu survival across a
rejected command. Added coverage: all five machines driven by `minigameInput`/`minigameTick`/
`minigameSkip` with machine tiers and rewards, cook_bento cannot claim tier 2 without input, direct
runtime dispatch during the intro is rejected untouched, focus clears across map entry, authored
hotspot look vs inert signage, typed menus for focused heroine/villager/hotspot with real commands,
frozen phase tables, invalid quiz/piano input refused without mutation, frozen
`CommandResult`/`SessionUpdate`, authored pickup proximity, unique photo ids across
delete/recapture/save-load (persisted counter), and deeply frozen events/effects.
`tests/application/r02/engineRegressions.test.ts` (4 tests) covers the review defects: one-time
villager favor rewards, atomic minigame initialisation with a neutral fallback, appointment
availability plus authored event start, and deadline settlement without spreading a hostile slot
array.
`tests/application/r02/bridge.test.ts` (6 tests): classification matrix, single-writer move with
revision, actual dialogue projection and modal blocking, frozen snapshots/projections,
connect/dispose lifecycle, save/load/title flow with `saveList` and Continue, `removePhoto` through
the facade with typed event, authored map entry and map-scoped pickup rejection, interaction target
validation, malformed payload refusal, first-person input, and `minigame.press/tick/skip` driving a
native machine.
`tests/application/createGame.test.ts` (24 tests) covers the contract with `FakeRuntime`, including
snapshot-install ordering; `tests/application/r02/world.test.ts` covers engine transition
application; `save.test.ts` covers the store behind the save commands.

Not done, and not claimed: `createShell.ts` still composes `LegacyRuntimeBridge`; no production page
dispatches through `EngineRuntime` or the facade; the iframe still renders and owns input. C034/C035
are therefore reported as browser-blocked/partially presentation-legacy. The cutover requires replacing
the runtime in `createShell`, deleting the legacy dispatch refusal, and re-running the browser shell
suite against the native session.

## 10. Revisit triggers

A slice becomes `COMMAND`; the shell needs a live native snapshot; Phase B replaces the renderer; or
the legacy artifact is used only as a test oracle. Each changes this matrix and ADR-006.
