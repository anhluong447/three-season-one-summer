# Art Bible — Three Seasons: One Summer

Phase A R03 visual contract. This document states intent and constraints; it is not evidence that any
asset looks good. Aesthetic approval belongs to the owner or a vision-capable reviewer and is recorded
separately from technical validation.

## 1. Visual target

A stylized Japanese seaside town in a nostalgic summer. Warm, inviting, human-scale, readable at a
glance. Stylized anime 3D, not photoreal. The player should recognize a place, not count polygons.

Pillars:

1. **Nostalgia before spectacle.** Late-afternoon light, weathered surfaces, small evidence of use
   (chalk marks, laundry, bicycles, vending machines), no heroic fantasy architecture.
2. **Human scale.** Doors around 2 m, benches around 0.45 m seat height, storefronts readable from
   the street. A wrong scale breaks the illusion faster than a low-poly silhouette.
3. **Coherent family.** One material language across props. Mixing scanned photorealism with flat
   low-poly is an explicit failure, even when each asset is individually legal and clean.
4. **Readable depth.** Foreground props frame, midground buildings carry identity, background
   silhouettes close the view. Density without clutter.
5. **Playable first.** The gameplay grid, collision contract and legacy camera remain authoritative.
   Art adapts to them; it does not move the world.

## 2. Reference principles, not copies

Reference products are studied for principles only: town exploration and seasonal atmosphere
(Natsu-Mon!), nostalgia and environmental detail (Boku no Natsuyasumi), compact recognizable town
places (Persona 4 Golden), composition and warmth (Shin chan: Shiro and the Coal Town), and
asset-pipeline engineering (Nuclear Harbor). No proprietary model, texture, character design, logo or
UI is reproduced. No reference product is implied to be a visual result of this game.

Links, access dates and the exact principle taken from each reference live in
[REFERENCE_REGISTER.md](REFERENCE_REGISTER.md). Reference images are not stored in this repository
unless their license explicitly permits it; none are stored in R03.

## 3. Palette

Proposed swatches, not locked material colors. Validate in the preview harness before baking a
palette into a material profile.

| Role | Hex | Use |
| --- | --- | --- |
| Warm off-white plaster | `#E8DFCC` | house walls, interior plaster |
| Weathered wood | `#7A5C42` | beams, benches, pier planks |
| Deep roof tile | `#4A4F52` | roofs, shadowed eaves |
| Muted blue-green | `#5F7F7A` | shutters, signs, painted metal |
| Deep vegetation | `#35523A` | tree canopies, hedges |
| Coastal water turquoise | `#5FA9A3` | sea planes (Phase B) |
| Summer sky | `#9CC7E0` | sky and bounce light |
| Evening coral | `#E39A78` | sunset highlights |
| Amber lamp | `#F2C078` | practicals and warm pools |
| Sand | `#C9B48D` | beach ground |
| Asphalt | `#5B5A57` | street surface |

Rules: no sharp neon as a default accent, no glossy plastic everywhere, no global random recolor.
Tint overrides must be measured and recorded per material profile, preserving the source variant.

## 4. Materials and light

- Environment uses restrained PBR or a stylized standard: roughness mostly 0.55–0.95, metallic
  near zero except deliberate metal (poles, rails, signage frames).
- Base color and emissive textures are sRGB; normal, roughness, metallic and AO are linear. Do not
  double-gamma or convert alpha away.
- No arbitrary darkening to fake shadow. No emissive used to compensate for missing lights.
- Alpha modes: OPAQUE default, MASK for cutout foliage, BLEND only where sorting is understood.
- Textures are selective, not photo-noise. Small props 512–1024 px; significant architecture up to
  2048 px. Preserve aspect ratio and repeat.
- MToon is reserved for future characters. It is not a Phase A dependency.

## 5. Composition and camera

Third-person is the primary proposal; first-person remains a supported mode. The current gameplay
grid and world mapping stay stable. Props must read both near and far; a single glamour shot is not
acceptance. Test silhouettes against a neutral studio light and at least one warm afternoon mood.

Preview uses a fixed neutral studio preset plus a summer-afternoon preset. Production morning,
afternoon, evening and night presets are Phase B. No production ocean or weather in Phase A.

## 6. Review rubric

License is a separate mandatory gate, never a weighted score.

| Dimension | Weight | What is judged |
| --- | --- | --- |
| Style fit | 30 | Belongs to a nostalgic Japanese summer town |
| Material/color cohesion | 20 | Works with the palette and neighboring assets |
| Silhouette/scale | 20 | Human scale, readable shape, correct pivot |
| Technical quality | 15 | Clean GLB, sane UVs, no artifacts, budgets |
| Reuse/modularity | 15 | Can be instanced, varied or reused |

An agent that cannot see images may record `NEEDS_REVIEW` with mechanical evidence only. It must not
claim aesthetic approval from a successful JSON parse or a non-blank screenshot.

## 7. Non-goals in R03

No final renderer, weather, full map production, bespoke heroine model, new gameplay, Blender/VRoid
GUI work, paid assets, or scraped/CC-NC/ND content. R03 proves a lawful pipeline and a coherent
material study, not the finished town.
