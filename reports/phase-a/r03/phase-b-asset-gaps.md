# Phase B asset gaps

Generated 2026-12-09T06:06:03.599Z. Coverage is what the manifest actually contains; it is not a promise about the final town.

## Material study coverage

| Category | Available IDs |
| --- | --- |
| interior | `prop.bed.001`, `prop.books.001`, `prop.chair.001`, `prop.chair.002`, `prop.desk.001`, `prop.lamp.001`, `prop.plant.001`, `prop.shelf.001`, `prop.window.001` |
| architecture | none |
| street | `street.bench.001`, `street.bin.001`, `street.cone.001`, `street.cooler.001`, `street.fence.001`, `street.hydrant.001`, `street.lamp.001`, `street.planter.001`, `street.pole.001` |
| nature | `nature.grass.001`, `nature.rock.001`, `nature.tree.001` |
| coastal | `coastal.pier.001` |
| material | none |
| character | none |

## Real-map needs

| Map | Covered now | Gap for Phase B |
| --- | --- | --- |
| Home | Bed frame, chair, table, shelf, book set, desk lamp, potted plant, roller-shutter window | Wardrobe, curtains, wall/ceiling light fixture, tatami/floor material, kitchen props; room shells are procedural. |
| Town Square | Utility poles, bench, street lamp, trash can, chain-link fence, planter, hydrant, traffic cone, commercial cooler | Japanese storefront/house modules, awning, vending machine, bicycle, hanging sign, overhead wires (procedural allowed). No CC0/CC-BY Japanese architecture pack had a verified direct GLB download; paid/itch.io packs were rejected rather than acquired. |
| Beach | Wooden pier module, rock, weed/grass, tree silhouette | Parasol, beach bench, coastal barrier, stall, sand terrain and water (procedural later). |
| Library | Bookshelf and book set | Reading tables, chairs, counter, paper/lamps, shelving variants. |
| Hotel | Bed, chair, table, lamp, plant | Reception desk, key rack, corridor props, signage. |
| Arcade | none | Cabinets, stools, prize shelf, neon signage — specialty props still missing. |
| Rooftop | none | Water tank, railing, AC units, laundry poles, roof material. |

## Reusable families

- Poly Haven props share a realistic, fine-detail material language; they need restrained PBR tinting and scale review before they read as one stylized town.
- Khronos sample assets are technically useful (quantization, meshopt, sheen/variants) but are not a visual family. Keep them as prototype fixtures and extension tests.

## Deliberate non-goals

- No Blender/VRoid GUI, no character rig retargeting, no final ocean/weather, no full town production.
- Terrain, water, roofs and wires are procedural in Phase B; do not acquire scanned terrain.
