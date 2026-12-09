# ADR-008 — Game grid is authoritative; world meters are a presentation mapping

**Status:** Accepted (R01). **Date:** 2026-12-09.

## Context

Legacy maps are tile grids (`data/<map>.json` rows), the 2D renderer uses `TILE = 32` px
(`js/game/World.js`), movement is tile-to-tile (`up [0,-1]`, …, 6.2 tiles/s), and first-person enter
places the camera at `(gridX + 0.5, z = gridY + 0.5)` with yaw `up 0, right PI/2, down PI,
left -PI/2`. Saves store integer grid `location`. Phase B needs metres and 3D orientation without
changing save data or walkability.

## Decision

Keep the gameplay grid authoritative. Define one pure mapping contract in
`src/domain/world/coordinates.ts`:

- Grid cell `(x, y)` covers half-open `[x, x+1) × [y, y+1)`; grid corner `(0,0)` is world `(0,0)`.
- `+X` is grid east, `+Z` is grid south, `+Y` is up; `metersPerTile` defaults to `1` and only rescales
  for presentation. Saved grid coordinates are never reinterpreted.
- `gridToWorld` returns the tile centre: `((x+0.5)·s, 0, (y+0.5)·s)`, matching spawns, anchors and
  first-person entry. `gridCornerToWorld` is for extents. `worldToGrid` floors, so boundaries belong
  to the higher cell and negatives become out-of-map cells.
- Facing is radians around `+Y`: up `0`, right `π/2`, down `π`, left `-π/2`; `yawToDirection` uses the
  legacy thresholds; compass degrees (`up 0 … left 270`) are a display convenience.
- Legacy canvas helpers keep `LEGACY_TILE_PX = 32` and the `(x+0.5)·tile` centre convention.
- Spawn/anchor resolution (`src/domain/world/mapSpatial.ts`) preserves legacy fallback order
  (`default`, `start`, `from_square`, `from_library`, first key) and half-open rectangle containment.

Walkability, collision and interaction come from grid/map data, not from mesh presence in a renderer.
Round-trip and boundary tests (negative/out-of-bounds, centre/edge) belong to the coordinates suite.

## Alternatives considered

- **Store metres in state**: changes save format and legacy parity for no gameplay gain. Rejected.
- **Use the renderer's mesh layout as truth**: couples gameplay to art and makes headless tests
  impossible. Rejected.
- **Pixel-space movement in the domain**: legacy 2D pixels are a view concern; 32 px is not a world
  unit. Rejected.

## Consequences

- Phase B can choose a different `metersPerTile` without touching saves or rules.
- Collision probes floor world positions consistently with legacy first-person.
- Renderers must render from grid/map data; they cannot add invisible walls by mesh.

## Implementation

`src/domain/world/coordinates.ts` and `src/domain/world/mapSpatial.ts` are the R01 implementation
(DOM-free, no Three.js). The mapping is derived from the legacy renderers and recorded in file
comments. R01 does not implement collision, movement simulation or a new renderer.

## Revisit trigger

Revisit if maps need non-square cells, rotated maps, or a non-zero world origin; those require a new
mapping version rather than silent reinterpretation.
