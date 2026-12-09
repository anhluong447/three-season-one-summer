# R02 parity report

- Generated: 2026-12-09T10:58:16.736Z
- Scenarios: 10/10 passed
- Coverage: not measured (no provider installed); thresholds not lowered
- Browser smoke: NOT_RUN_BY_PARITY

| Case | Status | Evidence |
| --- | --- | --- |
| C001 | PASS | parity.cases.test.ts C001 |
| C002 | PASS | parity.cases.test.ts C002 |
| C003 | PASS | parity.cases.test.ts C003 |
| C004 | PASS | parity.cases.test.ts C004 |
| C005 | PASS | parity.cases.test.ts C005 |
| C006 | PASS | conditions.test.ts; C006 matrix entry |
| C007 | PASS | effects.test.ts; C007 matrix entry |
| C008 | PASS | parity.cases.test.ts C008 |
| C009 | PASS | parity.cases.test.ts C009 |
| C010 | PASS | economy.test.ts; C010 matrix entry |
| C011 | PASS | parity.cases.test.ts C011 |
| C012 | PASS | parity.cases.test.ts C012 |
| C013 | PASS | parity.cases.test.ts C013 |
| C014 | PASS | parity.cases.test.ts C014 |
| C015 | PASS | parity.cases.test.ts C015/C016 |
| C016 | PASS | parity.cases.test.ts C015/C016 |
| C017 | PASS | parity.cases.test.ts C017 |
| C018 | PASS | parity.cases.test.ts C018 |
| C019 | PASS | parity.cases.test.ts C019 |
| C020 | PASS | parity.cases.test.ts C020 |
| C021 | PASS | world.test.ts all authored transitions and collisions |
| C022 | PASS | world.test.ts focus priority, hotspots, blocked gates |
| C023 | PASS | collect.test.ts all 23 pickups and rewards |
| C024 | PASS_WITH_PORT | collect.test.ts metadata + injected capture; canvas capture remains presentation legacy |
| C025 | PASS | minigames.test.ts race differential |
| C026 | PASS | minigames.test.ts quiz differential |
| C027 | PASS | minigames.test.ts piano differential |
| C028 | PASS | minigames.test.ts fishing differential |
| C029 | PASS | minigames.test.ts cooking differential |
| C030 | PASS | parity.cases.test.ts C030 |
| C031 | PASS | save.test.ts V1 fixtures, slots, list/remove |
| C032 | PASS | save.test.ts partial/missing fields and forecast rebuild |
| C033 | PASS | parity.cases.test.ts C033 |
| C034 | PARTIAL_BROWSER_BLOCKED | bridge.test.ts title/HUD/dialogue/menus; real browser smoke is separate |
| C035 | PARTIAL_PRESENTATION_LEGACY | bridge.test.ts modal blocking + lifecycle; keyboard/touch mapping stays presentation legacy |
| C036 | PASS | parity.cases.test.ts C036 |
| C037 | PASS | parity.cases.test.ts C037; parity scenarios 10 seeds x 30 days |

## Scenarios

| Id | Seed | Commands | Day | Ending | Result |
| --- | --- | --- | --- | --- | --- |
| seed-1-heroine | 1 | 98 | 30 | ending_friendship | PASS |
| seed-7-mixed | 7 | 99 | 30 | ending_friendship | PASS |
| seed-21-idle | 21 | 89 | 30 | ending_lonely | PASS |
| seed-42-economy | 42 | 149 | 30 | ending_lonely | PASS |
| seed-77-saveLoad | 77 | 121 | 30 | ending_friendship | PASS |
| seed-123-heroine | 123 | 99 | 30 | ending_friendship | PASS |
| seed-256-mixed | 256 | 99 | 30 | ending_friendship | PASS |
| seed-999-idle | 999 | 89 | 30 | ending_lonely | PASS |
| seed-1234-economy | 1234 | 149 | 30 | ending_lonely | PASS |
| seed-20240601-saveLoad | 20240601 | 123 | 30 | ending_friendship | PASS |

## Normalizers

- drop legacy raw dialogue node
- Command results: all state-changing commands; listSaves/exportSave/readSave excluded
- No gameplay field (affection, flags, items, day/slot, RNG, NPC location, event order, settlement cost) is normalized.
