# verification-aggregate — core

Generated 2026-12-09T13:20:41.883Z by `npm run verify:core`.
Branch `renaissance/phase-a1`, commit `6b13dc80698cb59ddb066178c8d4c6155ded577a`, tree `ff05c963834e4f56829048fcac8f713bfaa19f10`, worktree dirty (19 path(s) recorded).

## Environment

| field | value |
| --- | --- |
| platform | win32 |
| osRelease | 10.0.26300 |
| architecture | x64 |
| node | v24.14.1 |
| npm | 11.11.0 |
| cpus | 16 |
| memoryBytes | 34111545344 |
| browserExecutable | unknown |

## Steps

| step | status | exit | elapsed | evidence | reason |
| --- | --- | --- | --- | --- | --- |
| typecheck | PASS | 0 | 8075 ms | — | — |
| lint | PASS | 0 | 866 ms | — | — |
| arch:check | PASS | 0 | 1065 ms | — | — |
| test | PASS | 0 | 13024 ms | — | — |
| test:parity | PASS | 0 | 6021 ms | — | — |
| test:legacy | PASS | 0 | 3932 ms | — | — |
| content:validate | PASS | 0 | 1479 ms | — | — |
| test:save:browser | PASS | 0 | 2787 ms | — | — |
| test:assets | PASS | 0 | 1511 ms | — | — |
| verify:assets | FAIL | 0 | 1622 ms | reports/phase-a1/assets/qualification.json | exit 0 but evidence missing or stale: reports/phase-a1/assets/qualification.json |
| build | PASS | 0 | 862 ms | foundation/dist/index.html | — |

## Gates

| gate | name | status | reason |
| --- | --- | --- | --- |
| A1-0 | Baseline, content and scope | PASS | 2 step(s) passed: test:legacy, content:validate |
| A1-1 | Command/query contract and validation | PASS | 4 step(s) passed: typecheck, lint, test, test:legacy |
| A1-2 | Native runtime, single writer, isolated fallback | PASS | 2 step(s) passed: arch:check, build |
| A1-3 | Playability (features, maps, minigames, locale, ending) | PASS | 1 step(s) passed: test |
| A1-4 | Save safety, migration and deletion | PASS | 1 step(s) passed: test:save:browser |
| A1-5 | Parity, route qualification and coverage | PASS | 1 step(s) passed: test:parity |
| A1-6 | Browser E2E, lifecycle and network isolation | NOT_RUN | no executed step maps to this gate in the current profile |
| A1-7 | Asset qualification and 11-map gap plan | FAIL | failed: verify:assets (exit 0 but evidence missing or stale: reports/phase-a1/assets/qualification.json) |
| A1-8 | Clean checkout reproduction and strict aggregate | NOT_RUN | no clean-checkout evidence recorded; run the A.1.08.01 procedure |

## Coverage

Not measured in this profile (coverage is part of the phase-a1 profile only).

## Asset review state

22 assets classified against 22 manifest entries; aestheticApproval NEEDS_REVIEW is not a mechanical PASS. Classifications: BENCHMARK_FIXTURE=4, NEEDS_REVIEW=2, STYLIZATION_REQUIRED=16.

## Result

**FAIL** (exit 1). failed steps: verify:assets
