# A.1.07 Phase B asset gaps — all eleven maps

The native build still renders the world as a DOM grid. Everything below is the gap between
the 22 acquired kits and an authored 3D map; none of it exists today.

| Map | Existing kits | Missing shells / kits | Missing characters / VFX |
| --- | --- | --- | --- |
| home | `prop.bed.001`, `prop.desk.001`, `prop.chair.001`, `prop.shelf.001`, `prop.books.001`, `prop.lamp.001`, `prop.plant.001`, `prop.window.001` | room shell (walls/ceiling/floor), kitchen units, doors | heroine/villager models, portraits, weather VFX, ambient animation |
| square | `street.bench.001`, `street.bin.001`, `street.lamp.001`, `street.planter.001`, `street.pole.001`, `nature.tree.001`, `nature.grass.001` | town blockout buildings, fountain, stalls, signage | heroine/villager models, portraits, weather VFX, ambient animation |
| beach | `nature.rock.001`, `nature.grass.001`, `coastal.pier.001` | shoreline terrain, track surface, pavilion, sea shader | heroine/villager models, portraits, weather VFX, ambient animation |
| library | `prop.shelf.001`, `prop.books.001`, `prop.chair.001`, `prop.desk.001`, `prop.window.001` | library shell, mezzanine, stairwell, tea counter | heroine/villager models, portraits, weather VFX, ambient animation |
| hotel | `prop.bed.001`, `prop.chair.002`, `prop.lamp.001`, `prop.plant.001`, `prop.window.001`, `street.lamp.001`, `street.bench.001` | hotel facade, lobby, piano room shell, gazebo | heroine/villager models, portraits, weather VFX, ambient animation |
| arcade | `street.cone.001`, `street.bin.001`, `street.lamp.001`, `prop.chair.001` | arcade interior shell, cabinets, storefronts | heroine/villager models, portraits, weather VFX, ambient animation |
| rooftop | `prop.chair.001`, `prop.plant.001`, `street.bench.001` | roof shell, railing, night sky | heroine/villager models, portraits, weather VFX, ambient animation |
| cafe | `prop.chair.001`, `prop.chair.002`, `prop.desk.001`, `prop.plant.001`, `street.planter.001` | cafe shell, terrace, awning | heroine/villager models, portraits, weather VFX, ambient animation |
| city | `street.pole.001`, `street.lamp.001`, `street.bin.001`, `street.cone.001`, `street.hydrant.001`, `street.fence.001`, `street.bench.001`, `nature.tree.001` | promenade buildings, crosswalk, traffic | heroine/villager models, portraits, weather VFX, ambient animation |
| riverside | `nature.tree.001`, `nature.grass.001`, `nature.rock.001`, `street.fence.001`, `street.bench.001` | river terrain, bridge, reeds | heroine/villager models, portraits, weather VFX, ambient animation |
| shrine | `nature.tree.001`, `nature.rock.001`, `street.lamp.001`, `street.planter.001` | torii, stone steps, shrine building, lanterns | heroine/villager models, portraits, weather VFX, ambient animation |

Global gaps: no boot/heroine/villager character meshes, no UI icon set from 3D renders,
no audio assets, no LOD chain, no texture-atlas plan, no GPU budget measurement, and no
renderer integration to place a single kit instance.
