# A.1.07 asset budget — kit vs instance

Generated 2026-12-09T13:21:22.162Z from the authored manifest and R03 measurements.

A kit is one runtime GLB. An instance reuses that geometry with a transform; its cost is
`triangles = kit triangles` and `draw calls = kit primitives` per placed instance. The
native build has no 3D renderer yet, so zero instances are placed today; the map budgets
below are Phase B planning envelopes, not measured frame data.

Totals: 1180245 kit triangles, 243 primitive draw calls across 22 kits, 33.7 MiB runtime, 548.0 MiB estimated GPU memory.

| Asset | Category | Class | Tris (kit) | Draw calls/instance | Materials | Runtime | License |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `coastal.pier.001` | coastal | BENCHMARK_FIXTURE | 84780 | 12 | 2 | 3.3 MiB | CC0-1.0 |
| `nature.grass.001` | nature | NEEDS_REVIEW | 11116 | 5 | 1 | 957.7 KiB | CC0-1.0 |
| `nature.rock.001` | nature | STYLIZATION_REQUIRED | 14844 | 1 | 1 | 1.0 MiB | CC0-1.0 |
| `nature.tree.001` | nature | BENCHMARK_FIXTURE | 150124 | 2 | 2 | 3.5 MiB | CC0-1.0 |
| `prop.bed.001` | interior | STYLIZATION_REQUIRED | 49990 | 1 | 1 | 1.2 MiB | CC0-1.0 |
| `prop.books.001` | interior | NEEDS_REVIEW | 67306 | 40 | 2 | 954.0 KiB | CC0-1.0 |
| `prop.chair.001` | interior | STYLIZATION_REQUIRED | 724 | 1 | 1 | 301.0 KiB | CC0-1.0 |
| `prop.chair.002` | interior | STYLIZATION_REQUIRED | 39936 | 4 | 6 | 2.2 MiB | CC0-1.0 |
| `prop.desk.001` | interior | STYLIZATION_REQUIRED | 952 | 1 | 1 | 337.0 KiB | CC0-1.0 |
| `prop.lamp.001` | interior | STYLIZATION_REQUIRED | 24102 | 2 | 2 | 1.0 MiB | CC0-1.0 |
| `prop.plant.001` | interior | STYLIZATION_REQUIRED | 69806 | 3 | 2 | 1021.4 KiB | CC0-1.0 |
| `prop.shelf.001` | interior | STYLIZATION_REQUIRED | 10106 | 1 | 1 | 1.3 MiB | CC0-1.0 |
| `prop.window.001` | interior | STYLIZATION_REQUIRED | 1104 | 2 | 2 | 614.0 KiB | CC0-1.0 |
| `street.bench.001` | street | STYLIZATION_REQUIRED | 630 | 1 | 1 | 931.4 KiB | CC0-1.0 |
| `street.bin.001` | street | STYLIZATION_REQUIRED | 13960 | 8 | 2 | 2.3 MiB | CC0-1.0 |
| `street.cone.001` | street | STYLIZATION_REQUIRED | 17224 | 4 | 3 | 753.8 KiB | CC-BY-4.0 |
| `street.cooler.001` | street | BENCHMARK_FIXTURE | 208679 | 8 | 6 | 2.9 MiB | CC-BY-4.0 |
| `street.fence.001` | street | STYLIZATION_REQUIRED | 89232 | 26 | 2 | 2.3 MiB | CC0-1.0 |
| `street.hydrant.001` | street | STYLIZATION_REQUIRED | 86316 | 14 | 2 | 1.7 MiB | CC0-1.0 |
| `street.lamp.001` | street | STYLIZATION_REQUIRED | 30610 | 3 | 2 | 734.4 KiB | CC0-1.0 |
| `street.planter.001` | street | STYLIZATION_REQUIRED | 8094 | 1 | 1 | 975.6 KiB | CC0-1.0 |
| `street.pole.001` | street | BENCHMARK_FIXTURE | 200610 | 103 | 2 | 3.4 MiB | CC0-1.0 |

## Per-map Phase B instance envelopes

| Map | Planned kits | Instances | Worst-case triangles | Worst-case draw calls |
| --- | --- | --- | --- | --- |
| home | `prop.bed.001`, `prop.desk.001`, `prop.chair.001`, `prop.shelf.001`, `prop.books.001`, `prop.lamp.001`, `prop.plant.001`, `prop.window.001` | 8 | 224090 | 51 |
| square | `street.bench.001`, `street.bin.001`, `street.lamp.001`, `street.planter.001`, `street.pole.001`, `nature.tree.001`, `nature.grass.001` | 7 | 415144 | 123 |
| beach | `nature.rock.001`, `nature.grass.001`, `coastal.pier.001` | 3 | 110740 | 18 |
| library | `prop.shelf.001`, `prop.books.001`, `prop.chair.001`, `prop.desk.001`, `prop.window.001` | 5 | 80192 | 45 |
| hotel | `prop.bed.001`, `prop.chair.002`, `prop.lamp.001`, `prop.plant.001`, `prop.window.001`, `street.lamp.001`, `street.bench.001` | 7 | 216178 | 16 |
| arcade | `street.cone.001`, `street.bin.001`, `street.lamp.001`, `prop.chair.001` | 4 | 62518 | 16 |
| rooftop | `prop.chair.001`, `prop.plant.001`, `street.bench.001` | 3 | 71160 | 5 |
| cafe | `prop.chair.001`, `prop.chair.002`, `prop.desk.001`, `prop.plant.001`, `street.planter.001` | 5 | 119512 | 10 |
| city | `street.pole.001`, `street.lamp.001`, `street.bin.001`, `street.cone.001`, `street.hydrant.001`, `street.fence.001`, `street.bench.001`, `nature.tree.001` | 8 | 588706 | 161 |
| riverside | `nature.tree.001`, `nature.grass.001`, `nature.rock.001`, `street.fence.001`, `street.bench.001` | 5 | 265946 | 35 |
| shrine | `nature.tree.001`, `nature.rock.001`, `street.lamp.001`, `street.planter.001` | 4 | 203672 | 7 |

Envelope rules: a map over 250k triangles or 250 draw calls needs the Phase B instancing
and LOD pass before it can claim a frame budget. These are content costs, not GPU timings.
