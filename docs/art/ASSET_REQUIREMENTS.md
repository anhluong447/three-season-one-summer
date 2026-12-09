# Asset Requirements — R03

The enforceable contract for acquired models, manifests and the CLI pipeline. Numbers marked
"proposed" are review triggers, not hardware performance promises.

## 1. Coordinate and scale contract

- Units: meters. Up axis: +Y. Front axis: declared per asset; the harness frames by bounds.
- Pivot: `ground-center` for static props (centered in X/Z, minimum Y at 0). Authored pivots are
  allowed for doors or animation anchors and must be recorded as `runtime.pivot: authored`.
- Normalization wraps the scene roots in one node; geometry, skins, morph targets and animation are
  not baked. No normalize-all-to-unit-cube.
- Every manifest transform is finite; scale is positive. Measured bounds must match the loaded GLB
  within the harness's reported frame.
- Collision is metadata only in Phase A: `box` + `reviewRequired`, never an automatic physics mesh.

## 2. Triangle and texture budgets (proposed)

| Class | Triangles | Texture max | Notes |
| --- | --- | --- | --- |
| Small prop | 1k–5k | 512–1024 | Higher needs a recorded exception |
| Typical building | 5k–25k | up to 2048 | Facade modules may exceed with justification |
| Foliage | 1k–10k | 512–1024 | Cutout alpha; overdraw review |
| Hero prop | up to ~50k | 1024 | Bed frame/books accepted with metrics |
| Kit/architecture kit | measured | 1024–2048 | Pole kit 200k tris is an explicit exception |
| Character test | separate | separate | Rig, clips, morphs, VRM extension validated separately |

Record true triangles, primitives, materials, textures, bytes before/after, bounds, extensions and a
labelled GPU-memory **estimate**. Do not simplify geometry blindly to hit a number.

## 3. File and manifest contract

- Asset manifest: `art/manifests/assets.json`, schema `art/manifests/schema/assets.schema.json`.
- License registry: `art/manifests/licenses.json`, schema `licenses.schema.json`.
- Candidate register: `art/manifests/candidates.json`, schema `candidates.schema.json`.
- Scene definitions: `art/scene-definitions/*.json`, schema `scene.schema.json`.
- Source bundles: `art/source/<assetId>/` (never served).
- Quarantine: `art/quarantine/<assetId>/` (never served).
- Runtime GLB: `foundation/web/public/assets/models/<category>/<id-dashed>.glb`.
- Preview manifest: `foundation/web/public/asset-preview/manifest.json` (generated, do not hand-edit).
- Credits: `docs/CREDITS.md` generated from promoted entries.
- Reports: `reports/phase-a/r03/`.

IDs match `^[a-z][a-z0-9]*\.[a-z0-9-]+\.[0-9]{3}$`. Runtime paths are relative, safe, under
`assets/models/`, and hash-verified.

## 4. Status flow

`candidate` → `downloaded-quarantine` → `validated` → `processed` → `previewed` →
`approved-for-prototype`. `approved-for-production` requires a recorded visual approval and is not
set in R03. `needs-human-review` marks a blocked license, structural issue or missing aesthetic
review. Rejected candidates never enter `assets.json`.

## 5. Mandatory gates

1. **License and provenance.** Original page, author, exact license ID/URL, acquisition timestamp,
   per-file SHA-256, bundle hash, redistribution decision and required attribution. Unknown or
   testing-only licenses are rejected. CC BY requires credit; CC0 records it anyway.
2. **Network safety.** HTTPS only, host allowlist, bounded retries, per-file and total size caps,
    magic-byte checks, managed budget (300 MiB). No credentials, no scraping bypass, no embedded
    installers or scripts.
3. **Archive/path safety.** Reject absolute paths, drive letters, `..`, NUL and duplicate entries.
   Unpack only under quarantine/source roots.
4. **Structural validation.** GLB magic/version/length/chunk bounds, Khronos validator, finite
   positions/normals/UVs, negative-determinant warnings, required-extension allowlist.
5. **Determinism.** Same input hash + toolchain + config hash yields a stable manifest and expected
   semantic output. Binary determinism is reported per step, not assumed.
6. **Distribution.** Only promoted entries with a passing license gate may exist under
   `assets/models/`. Quarantine and source never ship.
7. **Preview.** Actual WebGL load through the isolated modern Three.js harness; ready/error state,
   real PNGs, pixel statistics, fixed camera/light. Blank or error captures fail the run. Aesthetic
   review remains `NEEDS_REVIEW` unless a human records approval.

## 6. Scene studies

`interior-material-study` covers bed/desk/chair/shelf/books/lamp/plant/window. `town-street-material-
study` covers three blockout building masses plus pole, bench, tree, fence, planter, hydrant, cooler,
lamp and cone. Blockouts are declared; they are not architecture assets. Scene transforms are finite,
instances have unique IDs, asset references must exist and units are meters. No NPC story, ocean
shader, new gameplay or final level design.

## 7. Commands

From the repository root:

```sh
npm run assets:catalogue
npm run assets:fetch -- --id prop.bed.001
npm run assets:inspect -- --id prop.bed.001
npm run assets:validate -- --id prop.bed.001
npm run assets:normalize -- --id prop.bed.001
npm run assets:optimize -- --id prop.bed.001 --profile interior-prop
npm run assets:preview -- --id prop.bed.001
npm run assets:preview -- --all --contact-sheet
npm run assets:report
npm run assets:verify
```

Offline tests: `npm --prefix foundation run test:assets`. No test may use the network.

## 8. Known R03 gaps

No verified Japanese architecture pack was lawfully downloadable; town buildings are blockouts.
No vending machine, bicycle, hanging sign, parasol or rigged character test was acquired. Specialty
map props (Arcade, Rooftop, Library counter, Hotel reception) remain Phase B work. See
`reports/phase-a/r03/phase-b-asset-gaps.md`.
