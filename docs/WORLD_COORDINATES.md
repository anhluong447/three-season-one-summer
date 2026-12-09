# World Coordinates — Grid-to-World Contract (R01.06)

Status: implemented in `src/domain/world/coordinates.ts` (mapping and facing),
`src/domain/world/mapSpatial.ts` (spawn/rectangle queries) and
`src/data/content/mapCatalog.ts` (immutable authored maps). Pinned to the
legacy conventions below, not to a new coordinate system.

## 1. Authority

The gameplay grid remains authoritative. A saved `location` keeps the authored
map ID and integer `x`, `y`, `dir` values; nothing in this contract rewrites a
save, and a renderer or collider never defines walkability by mesh presence.
Phase B may rescale the presentation through `WorldScale`, but grid integers and
their meaning stay fixed.

## 2. Evidence in the legacy source

| Fact | Source |
| --- | --- |
| `TILE = 32` px for the 2D view; `DIRECTION` steps `up [0,-1]`, `down [0,1]`, `left [-1,0]`, `right [1,0]` | `js/game/World.js:9`, `js/game/World.js:11` |
| First-person position is the tile **center**: `x = gridX + 0.5`, `z = gridY + 0.5` | `js/game/FirstPerson.js:58` |
| Cell membership is `Math.floor(x)`, `Math.floor(z)` | `js/game/FirstPerson.js:138-143` |
| Facing yaw is `up 0`, `right PI/2`, `down PI`, `left -PI/2`; forward is `(sin yaw, -cos yaw)` | `js/game/FirstPerson.js:12`, `js/game/FirstPerson.js:130-131` |
| The 3D ground spans the map from the corner cell and objects sit at `x + 0.5`, `z + 0.5` | `js/game/Render3D.js:74`, `js/game/Render3D.js:113` |
| Camera position is `(fp.x, height, fp.z)` with yaw applied on Y | `js/game/Render3D.js:258` |
| `width = rows[0].length`, `height = rows.length`; unknown tile characters are solid | `js/core/DataStore.js:146-147` |
| Solid decor blocks `Math.round(x - w/2) .. +w`, likewise for `y` | `js/core/DataStore.js:150` |
| The 2D renderer draws a tile at `x * 32 + 16` (sprite feet are offset `+30` px, renderer-only) | `js/game/World.js:249` |

## 3. The mapping

```
world.x = (grid.x + 0.5) * metersPerTile + originX      // tile center
world.z = (grid.y + 0.5) * metersPerTile + originZ
world.y = 0                                            // floor plane, Y is up

grid.x  = floor((world.x - originX) / metersPerTile)
grid.y  = floor((world.z - originZ) / metersPerTile)
```

- `+X` is grid right (east), `+Z` is grid down (south), `+Y` is up.
- Grid `(0, 0)` is the world origin corner; its center is `(0.5, 0, 0.5)`.
- One legacy world unit is one tile. `metersPerTile` defaults to `1` and exists
  only for Phase B scene scale; `originX`/`originZ` default to `0`.
- `gridCornerToWorld` returns the minimum corner (`grid.x`, `grid.z`) for
  extents; spawns, anchors and entities use `gridToWorld` (the center).
- `gridToCanvasPx` / `canvasPxToGrid` are the legacy 2D pixel pair
  (`(x + 0.5) * 32`). They are not gameplay coordinates.

API: `gridToWorld`, `gridCornerToWorld`, `worldToGrid`, `gridToCanvasPx`,
`canvasPxToGrid`, `isInsideGrid`, `isWorldInsideGrid`, `DEFAULT_WORLD_SCALE`,
`WorldScale`, `LEGACY_TILE_PX`.

## 4. Boundary, rounding and out-of-bounds rules

- A cell `(x, y)` is the half-open square `[x, x+1) × [y, y+1)`.
- A map of `width × height` contains exactly cells `0 ≤ x < width`,
  `0 ≤ y < height`; `x = width` or `y = height` is outside.
- `worldToGrid` uses `Math.floor`, matching first-person collision:
  `24.999` is cell `24`, `25.0` is cell `25` (outside a 25-wide map), and
  `-0.001` is cell `-1`.
- Exact lower edges belong to the higher cell; exact upper edges are outside.
  `gridToWorld` never clamps, so negative and far-out cells map linearly and
  round-trip: `worldToGrid(gridToWorld(p)) === p` for integer `p`, including
  negative and out-of-bounds values.
- `isInsideGrid` requires integer cells; use `worldToGrid` first for continuous
  positions. Out-of-bounds cells are solid to collision queries, which mirrors
  the legacy renderer's "outside the map is wall" check.

## 5. Orientation: radians, degrees and thresholds

Yaw is radians around `+Y`, clockwise when seen from above:

| Facing | Yaw | Compass degrees | Forward `(x, z)` |
| --- | ---: | ---: | --- |
| `up` (north) | `0` | `0` | `(0, -1)` |
| `right` (east) | `PI/2` | `90` | `(1, 0)` |
| `down` (south) | `PI` | `180` | `(0, 1)` |
| `left` (west) | `-PI/2` | `270` | `(-1, 0)` |

`yawToDirection` reproduces the legacy quadrant thresholds on a yaw wrapped to
`[0, 2PI)`:

- `up`: `yaw < PI/4` or `yaw >= 7PI/4`
- `right`: `< 3PI/4`
- `down`: `< 5PI/4`
- `left`: otherwise

So `PI/4` is right, `3PI/4` is down, `5PI/4` is left, `7PI/4` and `-PI/4` are
up. `normalizeYaw` returns `[-PI, PI)` for stored facing values, matching the
legacy update loop. `directionToCompassDegrees` exists for tooling; gameplay
uses the grid direction string, never degrees.

## 6. Spawns, anchors and transitions

All authored spawns and anchors are tile centers; `gridToWorld` is the only
conversion needed. Identifiers are preserved verbatim (map IDs, spawn keys,
anchor keys, transition targets, hotspot IDs).

Two legacy fallback chains are distinct and both are exposed:

1. `resolveSpawn` (named spawn for a transition/teleport, `Flow.spawnPos`):
   requested key → `default` → `start` → `from_square` → `from_library` →
   first authored spawn. The legacy caller's `{x: 1, y: 1}` literal is **not**
   content; this API returns `null` when a map authored no spawns.
2. `resolveRecoverySpawn` (unusable position after a map edit, `World.enter`):
   `default` → `start` → first authored spawn.

Transitions and hotspots are half-open rectangles in cells; the first authored
match wins. A transition's `spawn` names a spawn key on the **target** map, and
`cond`/`blocked` text are preserved for the caller to evaluate (this layer does
not evaluate condition expressions). Anchors have no fallback: an unknown key
returns `null`.

`createMapCatalog` validates the authored graph at load: duplicate map or
hotspot IDs, out-of-map cells and rectangles, unknown hotspot entry kinds,
dangling transition targets and missing target spawn keys all fail with a
`MapContentError` listing every issue. Unknown map IDs fail with
`UnknownMapError` from `require` and every map-scoped query; `has` and `get`
are the non-throwing lookups.

Catalog surface (all results frozen, all IDs verbatim):

| Member | Result |
| --- | --- |
| `mapIds`, `maps` | Authored order; `startMapId`, `start()` from config `startMap` |
| `has(id)`, `get(id)`, `require(id)` | Presence, optional document, required document or `UnknownMapError` |
| `spawn(id, key?)`, `recoverySpawn(id)` | `{ mapId, key, point }` or `null`; both fallback chains above |
| `anchor(id, key)` | `{ mapId, key, point }` or `null`; no neighbour guessing |
| `transitionAt(id, x, y)`, `hotspotAt(id, x, y)` | First authored half-open match or `null` |
| `tileAt(id, x, y)` | `{ char, solid }` in bounds, `null` outside |
| `isSolidAt(id, x, y)`, `isWalkableAt(id, x, y)` | Static authored collision; outside is solid |

A `MapDocument` carries `id`, `name`, `bgm`, `indoor`, `rows`, `width`,
`height`, `spawns`, `anchors`, `transitions`, `hotspots`, `ambient` and the
derived `solid` grid. Parsing never mutates or aliases the caller's JSON.

## 7. Collision convention

- Static collision is authored data only: `tiles[char].solid`, with unauthored
  tile characters treated as solid, plus every solid `decor` footprint rounded
  exactly like `DataStore` (`Math.round(x - w/2)`, `y` likewise).
- Solid decor blocks its whole footprint even where the underlying tile is
  walkable; the catalog test pins this with the square clocktower, the home sofa
  and the beach boat.
- Cells outside the map are solid. Heroine, NPC and player occupancy is dynamic
  session state and is never part of the immutable map document.
- A transition tile is not inherently solid; its `cond` gate belongs to the
  movement rule, not to authored collision.

## 8. Phase B guidance

- Build scene geometry from `gridToWorld`/`gridCornerToWorld`; place meshes at
  `world.y = 0` and use the grid for collision decisions.
- Choose `metersPerTile` for scene scale only. A different scale never changes
  saved `x`/`y`, spawn keys, or interaction ranges expressed in tiles.
- First-person eye height, interaction range (`2.7` tiles) and body radius
  (`0.3` tiles) remain presentation/gameplay constants until an explicit
  movement ADR changes them.
- Future elevation, rotation or non-rectangular maps require an ADR; this
  contract intentionally models one flat rectangular grid per map.

## 9. Tests

- `tests/domain/world/coordinates.test.ts` — center/corner mapping, scale and
  origin offsets, half-open boundaries, negative and out-of-bounds round trips,
  canvas pixels, yaw table, exact quadrant thresholds, wrapping.
- `tests/domain/world/mapSpatial.test.ts` — both spawn fallback chains, authored
  order, half-open rectangle queries, anchor lookup, grid sizes.
- `tests/data/content/mapCatalog.test.ts` — all 11 real maps: dimensions and row
  characters, square/home/beach spawns, anchors, square/library transitions,
  hotspots and effects, decor-derived collision, immutability and aliasing,
  unknown-ID policy, and collected validation failures.

## 10. Revisit triggers

- A movement ADR introducing slopes, multi-level maps, rotated maps or
  non-tile collision.
- A decision to store world-space positions in saves (would require save
  migration and a documented conversion of existing grid saves).
- New authored map fields or spawn fallback rules: update this document and
  the catalog validation together.
