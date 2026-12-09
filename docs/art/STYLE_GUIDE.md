# Style Guide — Three Seasons: One Summer

Practical modeling and assembly rules for R03 and Phase B. Numeric budgets are proposals pending
target-hardware measurement; they are review triggers, not performance claims.

## 1. Silhouette and form

- Simplify but design. Eaves, roof pitch, door frames, window grids, utility poles, gutters, signs
  and vending machines carry the Japanese seaside read more than surface noise.
- Avoid generic medieval fantasy packs as the default. Avoid sci-fi greebles, neon cyberpunk and
  oversized fantasy proportions.
- Storefronts are human-scale: ground floor 2.6–3.2 m, door about 2.0 m, bench seat 0.42–0.48 m,
  step riser 0.15–0.18 m. Verify with the ruler and a debug mannequin, not by eye alone.
- Roofs get readable eaves and a slight overhang. Utility poles get cross-arms, transformers and
  insulators; wires may be procedural.
- Character placeholders may be billboards or a neutral legal test rig. Never an official heroine.

## 2. Stylization level

Moderate. Between flat low-poly and photoreal. Rules:

- Smooth large planes; keep hard edges where construction implies them.
- One or two accent colors per building, not a rainbow.
- Weathered edges and subtle dirt are welcome; photo-noise, sharp neon and extreme outlines are not.
- Proportions stay near-realistic for architecture and furniture. Do not chibi-fy buildings.

## 3. Materials

- Environment: metallic-roughness PBR with restrained values. Paint and plaster are rough and
  non-metallic. Metal is metal only where the object is metal.
- Foliage: alpha MASK cutouts, double-sided only where required, minimize overdraw.
- Glass: prefer simple tinted/rough transparent or opaque panels in Phase A; avoid costly
  transmission until the renderer supports it.
- Keep textures power-of-two where practical. Never upscale a 512 texture to 2048 to look "AAA".

## 4. Palette discipline

Use the Art Bible palette as a family. A new asset should sit next to an existing one without
re-lighting. If a pack needs a global hue shift to fit, record the profile and tint in the manifest;
do not silently recolor.

## 5. Composition and placement

- Natural prop placement: benches face the view, bins sit near benches, planters soften corners,
  poles align along the street, signs face the approach.
- Density without clutter. Leave walking lanes and interaction hotspots clear; gameplay anchors win.
- Foreground/midground/background separation must survive the neutral studio light.
- Do not overwrite `maps/*.json` to fit a preview scene. Scene definitions are studies, not map data.

## 6. Naming and files

- Asset ID: `<category>.<slug>.<NNN>`, lowercase, for example `prop.bed.001`, `street.pole.001`.
- Runtime model: `assets/models/<category>/<id-with-dashes>.glb`.
- Source bundle: `art/source/<assetId>/` (never served by Vite).
- Quarantine: `art/quarantine/<assetId>/` (never served by Vite).
- Preview captures: `reports/phase-a/r03/previews/<assetId>/`.
- Scene definition: `art/scene-definitions/<scene-id>.json`.

## 7. Forbidden

- Blender/Unity/Unreal/Godot/VRoid GUI steps or proprietary editor files in the pipeline.
- Paid assets, paid APIs, logins, scraped content, CC-NC/ND material.
- Fake screenshots, invented benchmark numbers, invented license text.
- Shipping raw quarantine files, unapproved models or uncredited CC BY assets.
- Global unit-cube normalization that destroys meaningful world scale.

## 8. Review states

`needs-human-review` is the default aesthetic state for every acquired asset. Technical validation,
license clearance and preview capture do not change it. Only a recorded human or vision review may
set `approved`, and production approval additionally requires that record.
