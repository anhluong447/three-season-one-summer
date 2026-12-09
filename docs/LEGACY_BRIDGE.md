# Legacy Bridge — compatibility facade, audited surface and migration status

Status: R01 plus R02.11. The active shell bridge is `src/presentation/legacy/LegacyRuntimeBridge.ts`,
wired by `src/bootstrap/createShell.ts` against `src/application/ports/runtime.ts`. R02.11 adds two
uncomposed pieces: `src/application/game/engineRuntime.ts` (the native `RuntimePort`) and
`src/presentation/legacy/uiBridge.ts` (the MVI facade). Sections 1–8 describe the R01 bridge; section 9
records exactly what R02.11 added and what remains before the legacy UI can be retired.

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
| `MiniGames` results (`js/game/MiniGames.js`) | DEFERRED | iframe owns writes | R02.09 pure machines + `minigameResult`; presentation play remains legacy |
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
- Phase derivation: `title` before start, `ending` when `state.ending` is set, `minigame` when the
  engine machine or a dialogue minigame view is active, `dialogue` while the dialogue is active,
  otherwise `exploration`.
- `move` is accepted only in exploration; modal phases reject it with `reason: 'phase'`.
- Loaded state is checked by `isContractState` (a predicate, not a double cast) before it is applied.
- It owns no second snapshot cache, no RAF loop and no storage write outside `SaveStore`.

### MVI facade (`src/presentation/legacy/uiBridge.ts`)

`createLegacyUiBridge({session, album?})` classifies every legacy action once in `LEGACY_ACTIONS`:

| Class | Meaning | Examples |
| --- | --- | --- |
| `READ` | projection only; never dispatches | `save.list`, `hud.read`, `map.read` |
| `COMMAND` | one session command | `title.newGame`, `save.write`, `world.move`, `world.enter`, `world.photo`, `dialogue.choose`, `gift.give`, `shop.buy`, `collectible.pickup` |
| `VISUAL_ONLY` | local UI state | phone open/close, language/audio/gfx settings, toasts |
| `DEFERRED` | refused, with a reason | `title.toTitle` (no command), `save.remove` (store operation), unknown actions |

Rules enforced by the facade:

- `world.move` becomes `GameCommand {type:'move', dt, direction}`; it is refused with `reason: 'modal'`
  outside exploration.
- `dialogue.minigameResult` accepts only tiers `0 | 1 | 2`.
- Snapshots delivered to subscribers are frozen; the facade never exposes mutable engine state.
- `connect()` binds one session subscription and is idempotent; `dispose()` releases it and makes later
  dispatches return `DEFERRED/'disposed'`.
- `album.remove` goes through the injected `AlbumPort`, not through session state.
- `save.remove`, `exportSave` and `importSave` are store operations and stay outside the closed
  command contract.

### Evidence and remaining cutover

`tests/application/r02/bridge.test.ts` (4 tests): classification matrix, single-writer move with
revision, frozen snapshots, connect/dispose lifecycle, save/load/title flow, modal blocking.
`tests/application/r02/world.test.ts` covers engine transition application; `save.test.ts` covers the
store behind the save commands.

Not done, and not claimed: `createShell.ts` still composes `LegacyRuntimeBridge`; no production page
dispatches through `EngineRuntime` or the facade; the iframe still renders and owns input. C034/C035
are therefore reported as browser-blocked/partially presentation-legacy. The cutover requires replacing
the runtime in `createShell`, deleting the legacy dispatch refusal, and re-running the browser shell
suite against the native session.

## 10. Revisit triggers

A slice becomes `COMMAND`; the shell needs a live native snapshot; Phase B replaces the renderer; or
the legacy artifact is used only as a test oracle. Each changes this matrix and ADR-006.
