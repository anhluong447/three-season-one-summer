# Module Boundaries — layers, aliases and the enforced dependency rule

Status: R01. The rule is data plus code, not prose: `foundation/tools/architecture/rules.json`
holds the contract, `foundation/tools/architecture/check.mjs` enforces it over the resolved import
graph, `foundation/tools/architecture/origins.mjs` follows barrel re-exports, and
`foundation/tests/architecture/boundaries.test.ts` proves the checker fails on a deliberately
violating fixture. Changing a boundary means changing `rules.json` and the documented rationale
(ADR-003), not silencing a rule.

## 1. Layers

`src/` is a modular monolith with six layers. A file's layer is its first path segment under
`src/`; a root-level file such as `src/main.ts` is assigned the root layer (`bootstrap`).

| Layer | Path | May import |
| --- | --- | --- |
| `domain` | `src/domain/` | `domain` only |
| `application` | `src/application/` | `application`, `domain` |
| `data` | `src/data/` | `data`, `application`, `domain` |
| `infrastructure` | `src/infrastructure/` | `infrastructure`, `application`, `domain` |
| `presentation` | `src/presentation/` | `presentation`, `application`, `domain` |
| `bootstrap` | `src/bootstrap/`, `src/main.ts` | everything |

Composition happens only in `bootstrap` (`src/bootstrap/createShell.ts`); it is the only place that
constructs concrete adapters. `presentation` may touch the DOM and browser APIs, but only through
its own adapters and never by writing persisted gameplay state. `data` and `infrastructure` do not
import `presentation`. There is no base repository, base use case or global event bus.

`domain`, `application` and `data` are the **inner layers**. They may not import any external
package at all (`INNER_EXTERNAL_IMPORT`): no npm dependency, no `node:` builtin, no framework. A
pure library would need an explicit change to this document and to `rules.json`.

## 2. Aliases

Imports may use relative paths or these aliases. They must stay identical in four places:
`foundation/tsconfig.base.json` (`paths`), `foundation/vite.config.ts` and
`foundation/vitest.config.ts` (`resolve.alias`), and `rules.json` (`aliases`).

| Alias | Target |
| --- | --- |
| `@` | `src/` |
| `@domain` | `src/domain/` |
| `@application` | `src/application/` |
| `@data` | `src/data/` |
| `@presentation` | `src/presentation/` |
| `@infrastructure` | `src/infrastructure/` |
| `@bootstrap` | `src/bootstrap/` |

The checker resolves aliases itself, so a type-only or dynamic specifier cannot dodge the matrix by
spelling it differently.

## 3. What the checker rejects

| Rule | Meaning |
| --- | --- |
| `LAYER_IMPORT` | value import of a layer outside the importer's row |
| `TYPE_IMPORT` | `import type` / `import('…').Type` of a forbidden layer; type-only is not a loophole |
| `DYNAMIC_IMPORT` | `import('…')` of a forbidden layer |
| `REEXPORT_ORIGIN` | importing an `index` barrel that re-exports a module the importer may not touch; chains up to depth 8 |
| `UNRESOLVED_IMPORT` | a relative or alias specifier that resolves to no file |
| `ESCAPE_SOURCE_ROOT` | a specifier that resolves outside the analyzed root |
| `INNER_EXTERNAL_IMPORT` | an inner layer importing any package |
| `RUNTIME_CYCLE` | a value-import cycle (type-only edges ignored), reported with the full path |
| `FORBIDDEN_GLOBAL` | a platform global used as a value: `window`, `document`, `localStorage`, `fetch`, `performance`, timers, `navigator`, `location`, `process`, `globalThis`, `Math.random`, `Date.now`, … |
| `FORBIDDEN_CONSTRUCT` | `eval`, `new Function`, `window.TS`, `globalThis.TS` anywhere |
| `ALLOWLIST_STALE` | an allowlist entry that matched nothing |

Globals are layer-scoped: inner layers get the whole `forbiddenGlobals` list; `presentation`,
`infrastructure`, `bootstrap` get only `universallyForbiddenGlobals` (`eval`, `Function`, `require`,
`process`, `globalThis`). `window.TS` and `globalThis.TS` are rejected in every layer. Type positions
are exempt, so a type named `Image` or a `Window` interface reference is not a violation; a value
read is. The escape hatches are deliberate: a clock, random source, storage or document must be
injected as a port.

`npm run lint` is the second gate and covers what the graph cannot: no explicit `any`, no `as any`,
no `as unknown as X`, no `@ts-ignore`/`@ts-nocheck`, no `debugger`.

## 4. Compile-time enforcement

`foundation/tsconfig.inner.json` covers `src/domain`, `src/application` and `src/data` with
`lib: ["ES2022"]` and `types: []`. A DOM or Node global referenced by an inner file fails the
typecheck before the graph check ever runs. `npm run typecheck` runs three projects: inner (DOM-free),
web (`presentation`/`infrastructure`/`bootstrap`/`main.ts`, DOM and `vite/client`), and tools/tests
(Node types). `allowJs` is off; the legacy renderer is not compiled here.

## 5. Negative fixtures

`npm test` (and `npm run test:architecture`) runs `foundation/tests/architecture/boundaries.test.ts`.
It does not merely assert that today's graph has zero violations:

- `tests/fixtures/negative/src/` contains deliberate violations for `LAYER_IMPORT`, `TYPE_IMPORT`,
  `DYNAMIC_IMPORT`, `REEXPORT_ORIGIN`, `UNRESOLVED_IMPORT`, `ESCAPE_SOURCE_ROOT`,
  `INNER_EXTERNAL_IMPORT`, `RUNTIME_CYCLE`, `FORBIDDEN_GLOBAL` and `FORBIDDEN_CONSTRUCT`. The test
  requires exit code `1` and the presence of every rule class.
- `tests/fixtures/clean/src/` must exit `0` with zero violations and a non-zero edge count.
- One allowlist entry suppresses exactly one hit; a stale entry produces `ALLOWLIST_STALE` and a
  non-zero exit.
- `tests/fixtures/negative-dom/` references `document` from a domain file; its DOM-free typecheck
  must fail with `Cannot find name 'document'`.

A gate that only ever sees a clean graph cannot prove the rule works.

## 6. Exceptions

`foundation/architecture-allowlist.json` is the only exception channel. It is currently empty.

```json
{
  "version": 1,
  "entries": [
    {
      "rule": "FORBIDDEN_GLOBAL",
      "path": "foundation/src/presentation/legacy/someAdapter.ts",
      "name": "setTimeout",
      "reason": "what the exception is for",
      "removalTask": "the R02/R03 task that deletes it"
    }
  ]
}
```

Rules: one entry suppresses one matching violation; `name` narrows the match; `expiresWith` names
the milestone/decision that removes it. An entry that matches nothing fails the check, so the list
cannot rot. Test tooling and `presentation/legacy` are the only places where a platform exception is
even reasonable; a new exception in `domain`/`application` is a design error.

## 7. Adding a module

1. Put it under the owning layer (`domain/world/`, `application/usecases/`, …). New layers require a
   `rules.json` change and an ADR.
2. Use the alias for cross-layer imports; keep relative imports inside a feature.
3. Add the behavior test next to the others (`tests/domain/…`, `tests/application/…`, `tests/data/…`)
   and run `npm run typecheck && npm run lint && npm run arch:check && npm test`.
4. If a new platform dependency is unavoidable, add a port in `application/ports/`, implement it in
   `infrastructure/`, and wire it in `bootstrap/`; do not add an exception.

## 8. Revisit triggers

A new layer, a new external dependency for an inner layer, a second composition root, or a proposal
to run the legacy renderer inside the new bundle. Each is an ADR-level change; see ADR-003 and
ADR-006.
