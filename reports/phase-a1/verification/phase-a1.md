# verification-aggregate — phase-a1

Generated 2026-12-09T14:50:12.794Z by `npm run verify:phase-a1`.
Branch `renaissance/phase-a1`, commit `70e04596b60647ab3988e9dca4fc7f8b364fd5bf`, tree `be9e3b4dac66cebabffa16299eabccb8a10c0525`, worktree dirty (42 path(s) recorded).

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
| typecheck | PASS | 0 | 9790 ms | — | — |
| lint | PASS | 0 | 1047 ms | — | — |
| arch:check | PASS | 0 | 1331 ms | — | — |
| test | PASS | 0 | 16655 ms | — | — |
| test:parity | PASS | 0 | 8143 ms | — | — |
| test:legacy | PASS | 0 | 5160 ms | — | — |
| content:validate | PASS | 0 | 1896 ms | — | — |
| test:save:browser | PASS | 0 | 3469 ms | — | — |
| test:assets | PASS | 0 | 2052 ms | — | — |
| verify:assets | PASS | 0 | 2626 ms | reports/phase-a1/assets/qualification.json | — |
| build | PASS | 0 | 1179 ms | foundation/dist/index.html | — |
| test:coverage | PASS | 0 | 11707 ms | reports/phase-a1/parity/coverage-summary.json | — |
| test:e2e:legacy | PASS | 0 | 10287 ms | reports/phase-a1/browser/legacy-e2e.json | — |
| test:e2e:native | PASS | 0 | 192727 ms | reports/phase-a1/browser/native-e2e.json | — |
| test:lifecycle | PASS | 0 | 14624 ms | reports/phase-a1/browser/lifecycle.json | — |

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
| A1-8 | Clean checkout reproduction and strict aggregate | PASS | clean checkout PASS; matches HEAD |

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
