# verification-aggregate — phase-a1

Generated 2026-12-09T14:35:24.605Z by `npm run verify:phase-a1`.
Branch `renaissance/phase-a1`, commit `593a94eb5a77c6238803c7a28c77fbce8f2e743f`, tree `af4a7da9e0caf30864d8ecd631f6a7515dae699c`, worktree dirty (52 path(s) recorded).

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
| typecheck | PASS | 0 | 10483 ms | — | — |
| lint | PASS | 0 | 1193 ms | — | — |
| arch:check | PASS | 0 | 1553 ms | — | — |
| test | PASS | 0 | 18470 ms | — | — |
| test:parity | PASS | 0 | 8996 ms | — | — |
| test:legacy | PASS | 0 | 5883 ms | — | — |
| content:validate | PASS | 0 | 1882 ms | — | — |
| test:save:browser | PASS | 0 | 4544 ms | — | — |
| test:assets | PASS | 0 | 2801 ms | — | — |
| verify:assets | PASS | 0 | 2927 ms | reports/phase-a1/assets/qualification.json | — |
| build | PASS | 0 | 1272 ms | foundation/dist/index.html | — |
| test:coverage | PASS | 0 | 13432 ms | reports/phase-a1/parity/coverage-summary.json | — |
| test:e2e:legacy | PASS | 0 | 10232 ms | reports/phase-a1/browser/legacy-e2e.json | — |
| test:e2e:native | PASS | 0 | 194560 ms | reports/phase-a1/browser/native-e2e.json | — |
| test:lifecycle | PASS | 0 | 16082 ms | reports/phase-a1/browser/lifecycle.json | — |

## Gates

| gate | name | status | reason |
| --- | --- | --- | --- |
| A1-0 | Baseline, content and scope | PASS | 2 step(s) passed: test:legacy, content:validate |
| A1-1 | Command/query contract and validation | PASS | 4 step(s) passed: typecheck, lint, test, test:legacy |
| A1-2 | Native runtime, single writer, isolated fallback | PASS | 2 step(s) passed: arch:check, build |
| A1-3 | Playability (features, maps, minigames, locale, ending) | PASS | 2 step(s) passed: test, test:e2e:native |
| A1-4 | Save safety, migration and deletion | PASS | 1 step(s) passed: test:save:browser |
| A1-5 | Parity, route qualification and coverage | PARTIAL | 2 step(s) passed: test:parity, test:coverage; coverage statements 80.92% (target 90%), branches 67.55% (target 85%); coverage statements 80.92% (target 90%), branches 67.55% (target 85%) |
| A1-6 | Browser E2E, lifecycle and network isolation | PASS | 3 step(s) passed: test:e2e:legacy, test:e2e:native, test:lifecycle |
| A1-7 | Asset qualification and 11-map gap plan | PASS | 2 step(s) passed: test:assets, verify:assets; 22 assets classified against 22 manifest entries; aestheticApproval NEEDS_REVIEW is not a mechanical PASS |
| A1-8 | Clean checkout reproduction and strict aggregate | PASS | clean checkout PASS; tested unknown, HEAD 593a94eb5a77c6238803c7a28c77fbce8f2e743f |

## Coverage

| metric | measured | target |
| --- | --- | --- |
| statements | 80.92% | 90% |
| branches | 67.55% | 85% |
| functions | 89.27% | n/a |
| lines | 85.71% | n/a |

Status **PARTIAL** — statements 80.92% (target 90%), branches 67.55% (target 85%). Source: `reports\phase-a1\parity\coverage-summary.json`.

## Asset review state

22 assets classified against 22 manifest entries; aestheticApproval NEEDS_REVIEW is not a mechanical PASS. Classifications: BENCHMARK_FIXTURE=4, NEEDS_REVIEW=2, STYLIZATION_REQUIRED=16.

## Result

**FAIL** (exit 1). coverage below target: statements 80.92% (target 90%), branches 67.55% (target 85%)
