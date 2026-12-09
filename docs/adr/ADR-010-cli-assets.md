# ADR-010 — CLI asset production and licensing model

**Status:** Accepted (R01); R03 execution not started. **Date:** 2026-12-09.

## Context

Phase A prepares an asset pipeline for the Phase B Stylized Anime 3D renderer. Constraints: CLI-only,
no GUI-only tools, no purchases, accounts or paid APIs, no ripped or unclear-licence assets, and no
downloaded "free" asset assumed redistributable.

## Decision

Asset work is a headless CLI pipeline that acquires only lawful sources, records provenance for every
candidate, and promotes an asset only with licence evidence. Source archives are capped at
300 MiB and optimized prototype environment assets at 60 MiB; both are project budgets, not measured
usage. Approved runtime assets are served locally from the build; nothing is fetched from a CDN at
runtime. Primitives are allowed for blockouts, colliders, terrain, fixtures and procedural geometry,
not as a substitute for production art. No claim of visual quality is made from a successful file
parse or a single-scene preview.

## Alternatives considered

- **GUI DCC (Blender/Unity) as the pipeline**: forbidden by the CLI constraint and non-reproducible
  unattended. Rejected.
- **Marketplace/asset-store sourcing**: payment/account constraints and unclear redistribution.
  Rejected.
- **Runtime CDN asset loading**: violates static-build/offline policy. Rejected.

## Consequences

- The pipeline can run unattended and be re-run from a clean checkout.
- Coverage may be incomplete; gaps are reported, not filled with unlicensed assets.
- Licensing review is a gate (R03.03), not a documentation afterthought.

## Implementation

R03 owns the CLI commands, manifest schema and preview harness. R01 only reserves the structure
(`art/manifests`, `public/assets`, `tools/asset-pipeline`) and the build rule that assets are local.
No asset pipeline is implemented in R01; this is a decision record, not an execution report.

## Revisit trigger

Revisit when a lawful source needs an attribution format, when the storage budget is exceeded by an
approved candidate set, or when distribution terms (e.g. CC-BY) require runtime credits.
