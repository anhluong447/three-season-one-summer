# R02 Wave 1 checkpoint report

**Scope:** R02.01–R02.07. **Result:** PASS for the wave. **Baseline:** `b449855c191d1ac860d5cccf984cb38e6ec15dba`.

## What is authoritative now

The new headless engine (`src/domain/game/engine.ts` plus feature modules) owns the migrated rules and
is the single writer inside the application facade. The legacy core remains the oracle and the
presentation runtime; no dual-write path was introduced.

- Content: `src/data/content/catalog.ts` (validated, immutable index + localization)
- Rules: `src/domain/rules/{conditions,effects}.ts` (typed AST, no eval)
- State/time: `src/domain/session/state.ts` + `src/domain/shared/{rng,util}.ts`
- Social systems: `src/domain/relationship/*`
- Dialogue: `src/domain/dialogue/dialogue.ts`
- Events/schedules/endings: `src/domain/events/*`
- Flow/settlement/use cases: `src/domain/game/engine.ts`, `src/application/game/headlessGame.ts`
- Ledger: `reports/phase-a/r02/migration-ledger.json`

## Evidence

| Gate | Result |
| --- | --- |
| `verify:phase-a` | exit 0 after the last edit |
| `typecheck` / `lint` / `arch:check` | 0 errors; 39 files, 109 imports, 0 violations, empty allowlist |
| `npm test` | architecture 12; unit 14 files / 162 tests |
| `test:r02` | 7 files / 41 tests |
| `test:legacy` | 12 files / 146 cases + 62 save checks |
| `content:validate` | 0 errors, 3 baselined warnings, 0 new |

Differential cases: C001, C002, C003, C004, C005, C008, C009, C011, C012, C013, C014, C015, C016,
C017, C018, C019, C020, C030, C033, C036, C037. Focused unit/differential: C006, C007, C010.

## Known differences

1. Content ingress rejects duplicate IDs/malformed required records; legacy silently overwrote.
2. RNG state assignment does not normalise zero; construction does.
3. Dialogue views expose `nodeId` instead of the raw node object.
4. Autosave is an injected hook; the save envelope/store is R02.10.

## Not done

R02.08 world/movement, R02.09 collectibles/photo/minigames, R02.10 save store, R02.11 UI cutover,
R02.12 scenario harness. Cases C021–C029 and C031–C035 have no new-engine evidence yet.

## Next

Owner review, then R02.08 with C021/C022 differential evidence, keeping the architecture and
DOM-free gates at zero violations.
