# Material Profiles — R03

Profiles are runtime intents. The pipeline records them; it does not silently recolor geometry. Tint
or parameter overrides belong to the runtime adapter (Phase B) and must preserve the source variant.

## 1. Profiles

| Profile | Used by | Roughness | Metallic | Texture cap | Notes |
| --- | --- | --- | --- | --- | --- |
| `interior-wood` | bed, desk, chair, shelf | 0.6–0.9 | 0–0.05 | 1024 | Warm wood; no gloss varnish by default |
| `interior-fabric` | books, soft furnishings | 0.8–0.95 | 0 | 1024 | Avoid sheen unless the source provides it |
| `interior-plant` | potted plant | 0.55–0.9 | 0 | 1024 | MASK alpha for leaves; double-sided where authored |
| `architecture-plaster-wood` | facades, storefronts, shutters | 0.7–0.95 | 0–0.1 | 2048 | Warm off-white plaster, weathered wood, deep roof |
| `street-metal` | poles, lamps, bins, hydrants, fences | 0.35–0.7 | 0.4–0.9 | 1024 | Metal only where the object is metal |
| `street-paint` | bench paint, signage, cone | 0.5–0.8 | 0–0.2 | 1024 | Muted blue-green and warm accents |
| `nature-foliage` | tree, weed, planter greenery | 0.6–0.95 | 0 | 1024 | Cutout alpha; watch overdraw |
| `coastal-wood` | pier planks | 0.65–0.95 | 0 | 1024 | Salt-weathered wood, no plastic sheen |
| `coastal-rock` | rocks | 0.75–0.95 | 0 | 1024 | Neutral stone; avoid wet gloss |

## 2. Color and texture rules

- Base color and emissive maps are sRGB. Normal, roughness, metallic and AO maps are linear.
- Do not convert alpha away, and do not double-apply gamma on import.
- Alpha modes: OPAQUE unless cutout (MASK) or a deliberate translucent panel (BLEND with sorting
  review).
- Texture resize preserves aspect ratio. Small props 512–1024; significant architecture up to 2048.
- Normal maps are kept even when base color is compressed. WebP conversion skips `normalTexture`
  slots in the optimization profile.
- `EXT_texture_webp`, `EXT_meshopt_compression`, `KHR_mesh_quantization` and the material extensions
  actually used are declared in `runtime.requiredExtensions` and checked against the preview loader
  allowlist.

## 3. Light and tone response

The preview harness uses:

- `outputColorSpace = SRGBColorSpace`
- `ACESFilmicToneMapping`, exposure 1.0 (neutral) / 1.05 (summer afternoon)
- Hemisphere + key directional (soft shadows) + cool fill
- Fixed ground, 1 m grid, 10 m ruler

This is a test light, not a beauty render. It exists to reveal palette clashes, dark materials,
flattened normals, blown highlights and floating pivots.

## 4. Material review checklist

1. Does the asset read in the neutral studio preset without tint?
2. Does it sit beside the rest of its family without a hue jump?
3. Are metal and roughness plausible at the intended distance?
4. Does alpha survive optimization and loading?
5. Do normal maps still carry detail after WebP conversion?
6. Is the source variant kept for comparison, and is the optimized variant clearly derived?

## 5. Deliberate omissions

No baked MToon character materials, no ocean/weather shading, no post-processing stack, no global
random recolor. Those are Phase B (R05+) decisions and need their own review.
