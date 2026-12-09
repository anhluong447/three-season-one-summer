# ADR-002 — Strict TypeScript on a pinned toolchain

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

R00 established that the legacy code is untyped JavaScript executed in a VM/browser with implicit
globals. Migration needs type-level evidence that domain rules cannot reach browser APIs, and a
reproducible toolchain that does not depend on a floating `latest`.

## Decision

Use TypeScript with `strict`, `noUncheckedIndexedAccess`, `useUnknownInCatchVariables` and
`exactOptionalPropertyTypes`. Compile the inner layers with a separate configuration whose `lib`
excludes DOM and whose `types` excludes Node, so platform coupling is a compile error rather than a
convention. Pin Node LTS, TypeScript, Vite and Vitest versions in `foundation/package.json` and its
lockfile; read the exact versions from the lockfile, not from this document. `allowJs` is confined to
the legacy bridge and its test tooling, not used as a core escape hatch. Unsafe casts and `any` are
forbidden for new code by lint policy; a justified exception must be local and commented with the
reason.

Browser E2E uses the host's Chrome over a zero-dependency CDP client; no npm browser package is
required, and its absence does not block core typecheck or unit tests.

## Alternatives considered

- **Keep JavaScript with JSDoc types**: less migration friction, but no sealed DOM-free configuration
  and weaker narrowing for the command union. Rejected.
- **Loose TypeScript (`strict: false`)**: faster initially, but defeats the dependency contract and
  makes snapshot/settlement shapes unverifiable. Rejected.
- **Babel/esbuild-only transpile with no checker**: no static evidence at build time. Rejected.

## Consequences

- Every inner-layer import of `window`, `document`, `localStorage` or `process` fails typecheck.
- Strict optional properties force explicit handling of absent fields, which matches the legacy
  partial-save tolerance rather than hiding it.
- Typecheck is slower than plain transpile; unit tests stay fast and network-free.

## Implementation

`foundation/` holds the manifest, lockfile and configs (`tsconfig.inner.json` for the DOM-free inner
layers, `tsconfig.web.json` for presentation/infrastructure/bootstrap and their tests,
`tsconfig.node.json` for tools and Node tests).
The root manifest is untracked and owned elsewhere; it is not modified. Build/test commands are
documented in `docs/ARCHITECTURE.md` and the package scripts.

## Revisit trigger

Revisit if TypeScript's checker cost dominates CI, if `exactOptionalPropertyTypes` blocks a legitimate
port shape, or if the legacy bridge needs a wider `allowJs` surface than the isolated adapter.
