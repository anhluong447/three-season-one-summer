# Wave 4 checkpoint — A.1.05 parity/coverage, A.1.06 full browser E2E, A.1.07 asset qualification

Status: **A.1.05 PASS, A.1.06 PASS, A.1.07 PASS for the engineering audit; aesthetic approval is
explicitly NOT claimed.** Local checkpoint `a1-qualification` on `renaissance/phase-a1`
(not pushed, not merged). Wave 5 (`A.1.08` clean checkout and final handoff) is not started.

## A.1.05 — parity, route qualification and coverage

Generated from V2 content and two live engines (`HeadlessGame` and the V2 oracle):

- `reports/phase-a1/parity/ending-inventory.json` — all 15 authored endings, catalog order,
  fallback, condition boundaries, three priority-tie groups, and reachability:
  - `NATURAL_ROUTE`: `ending_mira`, `ending_rin`, `ending_yuki`, `ending_friendship`,
    `ending_lonely` (each actually reached by a 30-day trace).
  - `FIXTURE_CONDITION`: the other 10 (condition satisfiable on a crafted state; no natural
    trace reached it). `ending_lost_mira` is additionally exercised by an explicit fixture
    trace.
  - `BLOCKED_OR_UNREACHABLE`: none.
- `reports/phase-a1/parity/route-traces/` — eight 30-day traces (three romance, friendship,
  lonely, neglect-adverse, lost-mira fixture, reconcile-without-scar fixture). Every trace
  compares native and oracle state/RNG at checkpoints; all report `parity.ok = true`.
  Map entry uses the oracle adapter's `placeAt` entry point (the oracle has no movement
  command); every hop is an authored transition. Fixture routes are labelled in their trace.
- `reports/phase-a1/parity/case-matrix.json` — C001–C037, all 11 maps, all five minigames,
  21 effect opcodes observed in content and the condition grammar.
- `test:coverage` with `@vitest/coverage-v8 5.1.2`: 42 files, **80.92% statements,
  67.55% branches, 89.27% functions, 85.71% lines** for `src/domain` + `src/application`;
  no threshold was configured or lowered. Summary at
  `reports/phase-a1/parity/coverage-summary.json`.

## A.1.06 — full native browser E2E and lifecycle

`tests/integration/native-game.mjs` now proves, with real Playwright input against the
served production build:

- runtime identity, en/vi, save/export/delete/import, malformed import, quota-denied save,
  modal input gating, blur/visibility;
- all **11 authored maps** through authored transitions (`home`, `square`, `beach`,
  `library`, `hotel`, `arcade`, `rooftop`, `cafe`, `city`, `riverside`, `shrine`) with
  screenshots in `reports/phase-a1/browser/screenshots/`;
- all **five minigames** (race, quiz, piano, fishing, cooking) driven by real UI input and
  settled; piano is entered from a V1 midgame fixture with the authored `rin_e1` event
  recorded, then runs `rin_e2` and the authored menu event through the UI;
- ending render + restart, ten start/return cycles, twenty map changes, and two isolated
  browser contexts (fresh storage/runtime, rooftop in the second context).

Result: **109 checks PASS**, `reports/phase-a1/browser/native-e2e.json`.
Focused lifecycle: **6 checks PASS**, `reports/phase-a1/browser/lifecycle.json` (10 cycles,
20 map changes, one session/writer/subscription).
Legacy route: **20 checks PASS**, `reports/phase-a1/browser/legacy-e2e.json`.

### Defect found and fixed

Authored `enter` events never ran natively, so Rin/Yuki first meetings and the quiz/piano
menus were unreachable. `RuntimeProjection.world.pendingEvent` now exposes the authored
event, and the native controller starts it after an accepted command, movement frame or
idle (mirroring legacy `Flow.autoEvent`). The `event` command now also accepts an
`enter`-trigger event when the heroine is present and its condition currently runs.
Recorded as `A1-E2E-01` (RESOLVED) in `reports/phase-a1/issues.json`.

## A.1.07 — asset qualification and 11-map gap plan

`reports/phase-a1/assets/qualification.json` audits all 22 kits with kit-vs-instance
geometry and draw-call cost:

- 4 `BENCHMARK_FIXTURE` (over 100k triangles or over 3 MiB runtime),
- 16 `STYLIZATION_REQUIRED` (unit conversion, >2 materials, transmission or texture-transform),
- 2 `NEEDS_REVIEW` (within the measured kit budget).
- **Every asset keeps `aestheticApproval: NEEDS_REVIEW`.** No art approval is claimed.

Also written: `asset-budget.md` (kit totals and per-map Phase B instance envelopes for all
11 maps), `style-review.md`, `phase-b-gaps.md` (all 11 map shells plus global character/
audio/LOD/renderer gaps), `license-reverification.md` (CC0/CC-BY split and hash check).

## Verification (after the last code edit, from `foundation/`)

| command | result |
| --- | --- |
| `npm run typecheck` | exit 0 (inner, web, tools) |
| `npm run lint` | exit 0, 69 files clean |
| `npm run arch:check` | exit 0, 69 files / 220 imports / 0 allowlist |
| `npm test` | exit 0, 26 files / 283 unit tests |
| `npm run test:coverage` | exit 0, 42 files, 80.92/67.55/89.27/85.71% |
| `npm run test:parity` | exit 0, 24 tests |
| `npm run test:save:browser` | exit 0, 7 tests |
| `npm run test:assets` | exit 0, 53 tests |
| `npm run build` | exit 0 |
| `npm run test:legacy` | exit 0, node:test cases + 62 save-compatibility checks |
| `npm run content:validate` | exit 0 |
| `npm run assets:verify` | PASS, 22 promoted GLBs re-read |
| `npm run test:e2e` | exit 0, 20 legacy checks |
| `npm run test:e2e:native` | exit 0, 109 checks |
| `npm run test:lifecycle` | exit 0, 6 checks |

## Open items (explicit, not waived)

- 10 authored endings are reachable only through fixture conditions in this wave; no natural
  scripted route reached them. The inventory names the condition for each.
- The piano entry uses a V1 fixture save with `rin_e1` recorded; the minigame input and
  settlement are real UI, the route precondition is not natural.
- Only one adverse route (neglect) was attempted naturally and ended `ending_lonely`; the
  rival `lost_*` endings are exercised by a fixture event trace, not a natural loss.
- The native build still has no audio engine and no 3D renderer; the world remains a DOM grid.
  Phase B owns both.
- Asset geometry is measured, not rendered: no GPU/FPS claim. All 22 assets remain
  NEEDS_REVIEW aesthetically and 16 still need stylization/unit conversion.
