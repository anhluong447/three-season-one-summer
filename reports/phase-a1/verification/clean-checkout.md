# clean-checkout-reproduction — A.1.08.01

Generated for the Phase A.1 handoff from a fresh detached worktree at commit
`70e04596b60647ab3988e9dca4fc7f8b364fd5bf`, tree `be9e3b4dac66cebabffa16299eabccb8a10c0525`
(921 tracked files, `git status --porcelain` empty at start).

## Procedure

```bash
git worktree add --detach /d/gem-phase-a1-clean HEAD
cd /d/gem-phase-a1-clean/foundation    && npm ci   # exit 0, 6 s, lockfile unchanged
cd /d/gem-phase-a1-clean/tools/migration && npm ci # exit 0, 2 s, lockfile unchanged
# supply the two pinned untracked historical artifacts (see below)
cd /d/gem-phase-a1-clean/foundation && npm run verify:core  # exit 0, 65 s
git worktree remove --force /d/gem-phase-a1-clean && git worktree prune
```

## Result

`npm run verify:core` exit **0** — every mandatory step passed with fresh evidence:

| step | status | exit |
| --- | --- | --- |
| typecheck | PASS | 0 |
| lint | PASS | 0 |
| arch:check | PASS | 0 |
| test | PASS | 0 |
| test:parity | PASS | 0 |
| test:legacy | PASS | 0 |
| content:validate | PASS | 0 |
| test:save:browser | PASS | 0 |
| test:assets | PASS | 0 |
| verify:assets | PASS | 0 |
| build | PASS | 0 |

Gates: A1-0 PASS, A1-1 PASS, A1-2 PASS, A1-3 PASS, A1-4 PASS, A1-5 PASS, A1-7 PASS; A1-6 and A1-8
are `NOT_RUN` in the core profile by design (browser E2E belongs to `verify:phase-a1`, clean-checkout
to this record). Assets: 22 classified against 22 manifest entries, `aestheticApproval: NEEDS_REVIEW`.

## Prerequisites a bare checkout does not satisfy

A first attempt with only `foundation/npm ci` failed `test:legacy` (exit 1). The recorded run above
adds exactly these inputs:

1. `tools/migration` install — `tests/legacy/minigames/*` import `tools/migration/extract-legacy.mjs`,
   which needs `parse5`. Without it: `ERR_MODULE_NOT_FOUND: parse5`, 4 failing tests/files.
2. Two untracked historical artifacts, matched by `.gitignore`, re-hashed byte-identical in the
   clean worktree:

| file | bytes | sha256 | pinned by |
| --- | --- | --- | --- |
| `Three Seasons_ One Summer.html` | 5,407,915 | `575ef2f3d28017c4566cd31e43aab1b9b60284a748ff6e91bb54233f25697483` | `reports/phase-a/r00/source-manifest.provenance.json` |
| `Three Seasons_ One Summer.html.pre_overhaul_bak` | 1,761,090 | `a5e89196edf3e80129981b5439f716ee477126c39453c05647adcc463a602392` | `tests/legacy/oracle.cjs` `HISTORICAL_SHA256` |

Without them, `every oracle artifact matches its immutable provenance record`, `V2 published`,
`tests/legacy/save.test.cjs` and the three `C025-C029` provenance/differential tests fail. This is a
reproduction limitation of `test:legacy`, recorded here and in `final.md`; no gate was weakened.

## Raw aggregates from the interrupted attempt

`reports/phase-a1/verification/clean-checkout/tier-a-core.json` and `tier-b-core.json` are the raw
`verify:core` aggregates left by the interrupted earlier Wave 5 run (commit `593a94e`, superseded by this record at `70e0459`). Tier A records
`test:legacy` exit 1; tier B records `clean: true` and every step PASS. Neither file carries its own
procedure record, so the authoritative procedure, prerequisites and hashes are the ones above; the
tier files are kept only as corroborating raw output.

## Cleanup

Worktree removed with `git worktree remove --force` and `git worktree prune`; the directory no longer
exists and `git worktree list` shows only the five pre-existing worktrees. Machine-readable record:
`reports/phase-a1/verification/clean-checkout.json`.
