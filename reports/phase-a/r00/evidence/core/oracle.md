# R00.04–05 core oracle evidence

The core oracle runs the checked-out modular V2 source identified in [cases.json](cases.json) and, when available, the exact historical V1 backup identified by its raw HTML SHA-256. The historical loader uses the provenance parser to extract ordered scripts and strict JSON; it never executes the HTML or its data assignment. Neither revision is rebuilt or rewritten. `contentSha256` hashes sorted canonical JSON of the loaded record map; `oracleModulesSha256` hashes the ordered `[module path, SHA-256 of loaded source]` pairs. These are oracle inputs, not whole-tree or HTML hashes.

## Reproduce

From repository root, after installing the pinned migration parser dependency (`npm ci --prefix tools/migration`, if not already installed):

```sh
node --test tests/legacy/core.state.test.cjs tests/legacy/core.flow.test.cjs
```

An absent historical backup explicitly skips its three tests; a mismatched historical artifact fails the identity check. V1 is not reconstructed from V2 or inferred from the plan. `cases.json` records the scoped result, inputs, positive and negative probes, and gaps. C037 compares outcome steps, forced event order, final state, and emitted event data across fresh VM sessions for each revision.

## Adapter contract

`tests/legacy/oracle.cjs` exports `createLegacySession(content, seed, clock, storage)`, `loadHistoricalContent([htmlPath])`, `createMemoryStorage()` and `STUBS`. Defaults use source-tree content, fixed time `1700000000000` ms, and per-session memory storage. `content` may also be a flat `TS.Data.loadFiles` record map or an awaited historical descriptor. A `clock` may be milliseconds or an object implementing `now()`. A supplied storage adapter uses synchronous `getItem`/`setItem`/`removeItem`; reusing it across sessions intentionally shares saves.

`dispatch({type, ...args})` maps to the loaded revision's own Game/Flow/Dialogue/Save APIs. `newGame` calls Flow with the session seed or command override; `mainNewGame` calls the original `Game.newGame`, which chooses its seed from the injected clock. `mainLoad` starts a due forced event; plain `load`/`importSave` do not. `placeAt`, `dialogue`, and `event` act at core boundaries; they do not validate a clickable UI target, simulate movement, or synthesize a trigger. `session.TS` is for tagged synthetic setup and probes.

`getView()` returns the current dialogue view or `null`. `snapshot()` copies serialized state (null before the first game/load reset), active graph/node/options, view, pending operations, location, heroine resolution, last settlement, event history, observed event trace and both RNG states. `getWarnings()` copies original legacy warnings. `drainEvents()` consumes the observed trace, not the persistent event log. `dispose()` aborts the dialogue and removes adapter subscriptions. `exportSave(slot)` invokes the real writer to that slot and returns raw JSON or null; `dispatch({type:'readSave',slot})` reads an existing save without replacing it. `importSave(raw)` stages raw JSON under a temporary storage key and invokes the real loader. The oracle diagnostic snapshot is **not** a save payload: `flowLocation` remains null in both actual writers.

## Stub ledger and claim limits

| Boundary | What runs in the VM | What is not verified here |
|---|---|---|
| Global/environment | `window === globalThis` inside each VM. Minimal `document.readyState = 'loading'` and recording of the `DOMContentLoaded` registration. No network, UI boot, browser timers, rendering, or browser event loop. | Browser boot, CDP inputs, WebGL, real DOM/timing or listener lifecycle. |
| Clock, randomness and storage | Injected `Date`/`Date.now`; explicit Date arguments retain native semantics. Independent legacy-seeded `Math.random`; production `TS.GameState.rng` is unchanged. Supplied synchronous Storage or memory per session. | No real browser timing consumer or unseeded platform randomness; no browser localStorage/origin or quota guarantees. |
| Warnings and events | Original `TS.warn` in quiet mode and real GameState, DialogueManager and Flow emitter subscriptions. | Browser console noise, uncaught page errors and network requests. |
| Main UI and World | Actual `js/main.js` entry methods loaded with minimal UI fields and call recorders (`popAll`, `showHUD`, `toast`, `afterArrive`, World `freeze`, `enter`). Flow uses its original no-canvas branch, so it owns core location edits. | Canvas location/collision, actual UI modal/freeze handling, travel input and entity presentation. The C002/C018 assertions cover requested calls and core state only. |
| Audio and FX | Record BGM/SFX keys and fireworks request; no AudioManager, Web Audio or FX particles. | The cue producing actual sound or visible particles. |
| Minigames | Actual DialogueManager launches a minigame request node and handles an explicitly supplied result tier. No minigame code is loaded, stubbed or simulated. | Timing, controls, input cleanup and scoring; C014 covers only the race/cooking handoff. |

## Observed legacy edges relevant to decisions

- V1's day rollover uses `window.TS` inside a swallowed `try` block. C005 demonstrates the pressure changes do execute in the VM with the alias: near at 3, rival at 6, then decay by 3 from day four and clamp at zero. V2 instead runs the relationship/rival world tick; it does not update `knowledge.pull`.
- C006 demonstrates that condition validation is separate from evaluation: an unknown left-hand path compared with zero evaluates true while invalid syntax/missing paths can otherwise be false without warning. Preserve the distinction in characterization; any hardening belongs to a separately reviewed change.
- C010 demonstrates `removeItem(existingItem, -2)` increases its stack by two, and empty-key journal records are not deduplicated. No live change was made.
- C012/C014/C015 show that an event is written to history when started and stays marked even if dialogue aborts. Choice/node effects already executed are not rolled back. The UI/adapter must not silently reset legacy history to make an abort look atomic.
- C018 first finds the festival, then after the actual teleport finds `rnd_found_coins` eligible in the same slot. Pending slots after a forced interruption are not resumed automatically.
- C020 observes `npcCanGift` and `npcFavor` eligibility at the core boundary; these are caller/UI gates, not proof that direct reads/writes through all underlying commands are guarded.
