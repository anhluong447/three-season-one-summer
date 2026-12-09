# Wave 0 baseline

- Phase A source: `676ed7662afb521b3c098da47e12e95cde1d9db7`; published V2: `b449855c191d1ac860d5cccf984cb38e6ec15dba`.
- Authority, four owner-approved source differences, source hashes, map IDs and historical V1 distinction: `docs/adr/ADR-012-gameplay-baseline-v2.md`.
- Prepared baseline: typecheck, lint, architecture, unit, parity, asset tests, build, legacy tests, content validation, asset verification and legacy shell E2E passed. Commands and initial failures: `baseline.json`; raw logs: `phase-a1-baseline-logs/` at the worktree root.
- The baseline digest pins mixed line endings. `.gitattributes` now sets LF for text, preserves the pinned binary-like HTML/vendor blobs, and requires CRLF for the two strings files. An all-index checkout under `core.autocrlf=true` reproduced the approved aggregate and pinned HTML, SaveManager, glTF and fixture-manifest hashes. No expected hashes were changed.
- Fresh checkout with the attribute policy: `test:legacy`, `content:validate`, `assets:verify`, `build` and legacy `test:e2e` all passed. The historical artifacts were copied separately and verified against their pinned hashes.
- Historical V1 source copies used for legacy tests matched `legacy/original/pointers.json`. No real browser profile or user saves were used.
- The legacy browser suite is not native gameplay proof. `npm run assets:preview -- --id prop.bed.001` passed with one captured asset and a pixel-identical repeat; this is not a GPU performance measurement.
