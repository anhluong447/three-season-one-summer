# R02 Wave 2 checkpoint report

**Scope:** R02.01–R02.12. **Result:** PASS for the wave. **Baseline:** `b449855c191d1ac860d5cccf984cb38e6ec15dba`.
**Full parity signoff:** NOT_GRANTED — the production cutover is R03 work.

## What is authoritative now

The headless engine owns every migrated rule and is the single writer inside the application facade.
The legacy core remains the oracle and the presentation runtime; no dual-write path exists.

- World: `src/domain/world/{gridWorld,coordinates,mapSpatial}.ts` — tile movement, collision,
  transitions, focus, freeze, first-person collision.
- Collectibles/photos: `src/domain/world/collect.ts` — visibility, pickup, rewards, album metadata.
- Minigames: `src/domain/minigames/*` — race, quiz, piano, fishing, cooking; injected random.
- Save: `src/domain/save/{codec,migrate}.ts`, `src/application/save/saveStore.ts` — new namespace,
  legacy fallback, V1 promotion, bounded import/export.
- Bridge: `src/application/game/engineRuntime.ts`, `src/presentation/legacy/uiBridge.ts` — native
  `RuntimePort` and MVI facade; **not composed** by `createShell` yet.
- Parity: `tests/application/r02/support/parityEngine.ts`; reports in this directory.

## Evidence

| Check | Result |
| --- | --- |
| `npm run verify:phase-a` | exit 0 after the last edit |
| `npm test` | 20 files / 196 tests |
| `npm run test:parity` | 2 files / 23 tests; 10/10 scenarios (seeds 1…20240601, 30 days) |
| `npm run test:e2e` | 20 browser checks |
| `npm run arch:check` | 54 files, 150 imports, 0 violations |

Parity artifacts: `parity-report.json`, `parity-report.md`. Module ledger: `migration-ledger.json`
(12 modules; R02.11 is `LEGACY_BRIDGED` because the shell still uses the R01 bridge).

## Known gaps

C024 is `PASS_WITH_PORT` (canvas encoding stays presentation). C034/C035 are partial (facade unit
tests pass; production cutover and browser-driven native play are not done). Parity coverage
percentages are not measured; no provider is installed. R03 has not started.
