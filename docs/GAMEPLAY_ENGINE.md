# Gameplay engine — world, collectibles, photos and minigames

Status: R02.08 (world), R02.09 (collectibles/photo/minigames), R02.12 (scenario evidence). The modules
below are pure TypeScript under `src/domain/`; they read content through `ContentCatalog`, receive
randomness and the clock as injected ports, and never touch the DOM, timers, storage or the legacy
artifact. `GameEngine` owns them; `HeadlessGame` exposes commands.

## 1. World model

`src/domain/world/gridWorld.ts` is the movement, collision, focus and transition rule set. The oracle
is the shipped `js/game/World.js` loaded in `tests/legacy/oracle.cjs`; `tests/application/r02/world.test.ts`
drives both with the same inputs.

### Tile movement

| Constant | Value | Meaning |
| --- | --- | --- |
| `GRID_SPEED_TILES_PER_SECOND` | 6.2 | tile interpolation rate |
| `BLOCKED_WARNING_COOLDOWN` | 1.2 s | one warning per cooldown window |

`update(dt, heldDir)` returns ordered `WorldSignal`s: `arrived`, `transition`, `blocked`, `entered`.
Signals are facts; applying a transition's destination is the engine's job, not the world's.

Rules ported exactly:

- One-tile interpolation; a held direction is sampled once per frame, and the direction changes even
  when the target tile is blocked.
- Solid tiles, map bounds and gaps reject movement; the player keeps the last walkable tile.
- `syncLocation` writes `persistedLocation` only where the legacy `_sync` runs, so
  `GameState.location` keeps the same lag as the shipped game.
- A gated transition emits `blocked` with the localized message, at most once per cooldown, and does
  not enter the tile.

### Focus and interaction

`findFocus()` resolves in legacy priority order: heroine on the facing tile, then authored ambient
villager, then hotspot (including the tile the player stands on). Hotspot gating uses the injected
`isHotspotVisible` (condition plus slot) and `checkCondition` for transition validity.
`freeze(true)` suppresses interaction while dialogue or a minigame owns input; `frozen` is explicit
state, not a UI convention.

### First person

`updateFp(dt, input)` ports `FirstPerson.update`: walk/run speeds, radius `0.3`, entity radius `0.62`,
continuous collision against solid tiles and occupants, and lane recovery on map entry. `fp` holds
`{x, z, yaw, pitch}`. Grid and first-person positions stay in sync: a tile change updates the tile
player, and `resetFp()` re-centres the camera for the current map. The differential test drives both
implementations for twelve frames on three maps and asserts positions to 12 decimal places.

## 2. Collectibles and photos

`src/domain/world/collect.ts` owns the 23 authored items, their sets and their rewards.

- `visible(state, mapId, checkCondition)` — authored map match, not yet owned, optional `cond` true.
- `pickNear(...)` — proximity pickup with grid radius `0.75` / first-person `0.95`, freeze gate and
  already-owned guard; stamps `{day, slot}` and applies set thresholds in authored order.
- Set completion emits the authored reward effects and a one-time all-sets bonus (money, in the legacy
  flow). The engine runs effects and records the event; it does not duplicate rules.
- Unknown ids are rejected (`accepted: false`, `item: null`) rather than silently ignored.

Photos:

- `photoSubject` picks the framing subject: heroine in range (`7` grid, `9` first-person) with the
  first-person cone (`0.55`), otherwise the place name.
- `recordPhoto` caps the album at 30, assigns a stable id, stores `{id, day, slot, map, place, who, img}`
  and returns `firstOfDay` plus the `photos_<heroine>` flag key that awards affection once per day.
- `removePhoto` deletes by id and reports whether anything changed.
- Image bytes are a `capture: () => string | null` port. The legacy canvas encoder stays presentation
  code; the pure layer only stores the returned data URL. Tests inject a synthetic capture.

## 3. Minigames

`src/domain/minigames/` contains one state machine per authored game: `race`, `quiz`, `piano`,
`fishing`, `cooking`. Each implements `MinigameMachine` (`update`, `press`, `skip`, `result`,
`view`, `validPress`) and takes `config` plus an injected `RandomPort`; there are no timers and no
DOM.

`createMinigame(game, params, context)` maps a dialogue `minigame` node to a machine, reading
`fitness`/`charm`/`intellect` from the engine state. Unknown games return `null` and produce a warning,
matching the legacy refusal.

Scoring arithmetic is the legacy tier arithmetic (`tierOf`: `>=2` → 2, `>=1` → 1, else 0). Rewards are
returned as item ids in `MinigameResult.rewards`; inventory mutation stays in the engine. Precision,
duplicate-finish and skip behavior are asserted against `tests/legacy/minigames/harness.cjs` by running
the real `MiniGames.run` and the new machine with the same scripted random draws.

Every machine returns a fresh, deeply frozen `view()` with the fields a view needs: race round,
phase timer, last machine-measured reaction and diffs; quiz question, option texts, remaining time,
index and correct count; piano clock, beat, notes plus hit/miss flags, hits and combo; fishing cast,
timer, marker, zone and caught count; cooking step, timer, marker, zone and points. Results are
frozen too. `validPress(value)` is the machine's own input authority: a quiz index outside the
authored option list or a piano lane outside 0-3 is refused, and `press` ignores it without touching
locked/combo/timer state. A race ignores the caller's timestamp and measures the reaction from the
accumulated frame time since GO (including the leftover inside the frame that crossed GO). Skip keeps
the legacy neutral tier (`finish(1)`), including for race.

## 4. Engine wiring

`GameEngine` (`src/domain/game/engine.ts`) owns `world`, `collect` and an optional `minigame` machine.
Commands reach it through `HeadlessGame`:

| Area | Commands |
| --- | --- |
| World | `enterMap`, `frame`, `frameFirstPerson`, `setFirstPerson`, `interact`, `interactionMenu`, `snapPhoto`, `removePhoto` |
| Social | `startNpcChat`, `startNpcGift`, `startNpcFavor`, `startNpcGossip`, `startSpecialEvent` |
| Minigames | `minigameBegin`, `minigamePress`, `minigameTick`, `minigameSkip`, machine `view()` |
| Session | existing R02.07 commands, plus `event`/`npcChat`/`npcGift`/`npcFavor`/`npcGossip`, `move` (`{dt, direction}`) while exploring and `minigameInput`/`minigameTick`/`minigameSkip` while a machine runs |

Engine behavior on transitions: the world reports the crossed transition, the engine applies the
destination spawn immediately, persists the new location, emits `world.transition`/`world.arrived`, and
refreshes occupants. The legacy UI applies the same destination after its fade; the differential test
compares `GridWorld` against `World` and the engine wiring is tested separately (see §6).

`placeAt`/`setLocation` re-enter the world with the authored spawn so collision recovery is uniform.
`GridWorld.enter` and `walkable` require integer tile coordinates, so a fractional persisted location
recovers to the authored spawn like any other unusable cell instead of indexing past the solid grid;
the load probe mirrors that test before it commits.
`GridWorld.enter` clears focus and the engine recomputes it after occupant sync, so focus never leaks
from the previous map. Freeze is tied to dialogue/minigame/ending phases by the session, not by the
world. The session instantiates a machine when an accepted command enters its authored minigame node;
the three minigame commands drive the existing machine and its own result supplies tier and rewards.

## 5. Save integration

`applyLoadedState` and `loadGame` rebuild session state, re-enter the world at the persisted location,
clear the minigame machine, un-freeze and resume a due forced event. RNG state is restored before the
first post-load command. Details of the envelope, migration and store live in
[`SAVE_MIGRATION.md`](SAVE_MIGRATION.md).

## 6. Evidence and known differences

- `tests/application/r02/world.test.ts` (8 tests) — every authored transition on all 11 maps, wall and
  bound probes, hotspot priority/gating, blocked cooldown, first-person differential, engine transition
  application, interact/freeze.
- `tests/application/r02/collect.test.ts` (5) — all 23 pickups and rewards against the legacy `Collect`
  VM, radius/freeze/slot behavior, photo subject/metadata/cap, injected capture. The session command
  additionally enforces the same authored pickup radius, and the photo id counter is persisted in
  `flags.photoSeq` so a deleted id never returns after delete or save/load.
- `tests/application/r02/minigames.test.ts` (11) — race/quiz/piano/fishing/cooking differential,
  skip and duplicate-finish, frozen per-game views, machine-measured race timing, neutral race skip,
  and invalid quiz/piano input without mutation.
- `tests/application/r02/parity/parity.test.ts` (3) — ten 30-day playthroughs and report generation.

Documented differences, none silent:

1. The engine applies a transition immediately; the legacy UI waits for the fade. The rule source
   (`GridWorld` vs `World`) is byte-compared, and engine application is asserted once.
2. First-person focus and photo capture remain presentation concerns; the pure layer consumes a
   capture port and a normalized subject string.
3. Minigame randomness is an injected port. Production wires `Math.random`; tests script draws. This is
   the only place where the new code does not read the session RNG directly, matching the legacy
   `MiniGames` use of `Math.random`.
4. Ambient NPCs are mirrored from the schedule per frame; the pure world does not own wandering.
