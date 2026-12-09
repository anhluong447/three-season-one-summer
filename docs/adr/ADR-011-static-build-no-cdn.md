# ADR-011 — Static build, no runtime CDN, offline verification deferred

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

The existing product is a single HTML file that runs from disk and from a static host. The new
foundation adds a Vite-built shell and an asset pipeline, creating a temptation to pull Three.js,
fonts or decoders from a CDN. Phase A also cannot promise offline fresh-start or `file://` support
for the new build.

## Decision

Produce a static build served from a local/static host. All scripts, fonts, decoders and assets are
bundled or served relative to the deployment base; no runtime CDN or remote fetch is a dependency of
startup or gameplay. Keep the legacy portable HTML as a separate artifact. Verify the production
build with a static server and non-local network blocked; treat `file://` and fully offline
fresh-start as deferred to a later release decision, not as Phase A guarantees. Development-only
debug hooks are disabled in production builds.

## Alternatives considered

- **CDN-hosted libraries/assets**: simpler caching story, but breaks the constraint and makes the
  build unreproducible behind a firewall. Rejected.
- **Promise offline/`file://` now**: unverified claims; the new shell uses module loading and may
  need a server. Rejected as a Phase A guarantee.
- **One HTML bundle for old and new renderer**: bundles both runtimes and mixes artifacts. Rejected.

## Consequences

- Startup works behind a firewall and on a static host with the repository's files.
- Offline capability is explicitly unverified; release notes must not claim it.
- Asset size budgets and code splitting matter more because everything ships locally.

## Implementation

The foundation build emits static output; verify with the local preview/static server and blocked
non-local network. The legacy HTML remains untouched and separately playable. Exact output paths and
serving commands are recorded from the actual build configuration, not invented here.

## Revisit trigger

Revisit at release packaging (R11) when offline/PWA/file:// support is evaluated, or if an approved
decoder requires a separate origin.
