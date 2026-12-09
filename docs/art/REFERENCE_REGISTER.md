# Reference Register — R03

Accessed 2026-12-09 on the execution host. Links are recorded for principles and verification; no
reference image or proprietary file is stored in this repository. Reference products are not claimed
as visual results of this game.

| # | Reference | URL | Principle taken | Verified / notes |
| --- | --- | --- | --- | --- |
| 1 | Natsu-Mon! 20th Century Summer Kid | https://www.bokunohito.com/ | Town exploration, seasonal atmosphere, small-town summer | Product reference only; no assets downloaded |
| 2 | Boku no Natsuyasumi | https://www.playstation.com/en-us/games/boku-no-natsuyasumi/ | Nostalgia, environmental detail, rural summer pacing | Product reference only; no assets downloaded |
| 3 | Persona 4 Golden | https://www.atlus.com/persona4golden/ | Compact, recognizable town places; human-scale streets | Product reference only; no assets downloaded |
| 4 | Shin chan: Shiro and the Coal Town | https://shinchan-games.com/ | Composition, warmth, gentle stylization | Product reference only; no assets downloaded |
| 5 | Nuclear Harbor renderer | https://github.com/nhhthong/nuclear-harbor/blob/main/src/core/Renderer.ts | Engineering reference for renderer structure | Plan reference; not re-read in R03 |
| 6 | Nuclear Harbor asset pipeline | https://github.com/nhhthong/nuclear-harbor/tree/main/tools/asset-pipeline | Engineering reference for CLI pipeline shape | Plan reference; not copied |
| 7 | Nuclear Harbor screenshots | https://github.com/nhhthong/nuclear-harbor/blob/main/scripts/screenshots.mjs | Screenshot automation patterns | Plan reference; our capture code is independent |
| 8 | Poly Haven license | https://polyhaven.com/license | CC0 permission for assets | Verified 200: assets may be used commercially and redistributed; credit not required |
| 9 | Poly Haven public API | https://api.polyhaven.com/files/potted_plant_01 | Machine-readable file list, sizes, md5 | Verified 200 with bundle URLs and include map |
| 10 | Khronos glTF Sample Assets | https://github.com/KhronosGroup/glTF-Sample-Assets | Lawful test GLBs and extension coverage | Verified README/metadata.json per acquired model |
| 11 | Khronos CC BY 4.0 deed | https://creativecommons.org/licenses/by/4.0/legalcode | Attribution and modification notice | Registry license text link |
| 12 | Khronos CC0 1.0 deed | https://creativecommons.org/publicdomain/zero/1.0/legalcode | Public-domain dedication | Registry license text link |
| 13 | 3DRT testing license | https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/LICENSES/LicenseRef-3DRT-Testing.txt | Why Virtual City is rejected | Verified: license is valid only if the applicable fee is paid; testing-only grant |
| 14 | glTF 2.0 specification | https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html | GLB container, extensions, color semantics | Normative reference |
| 15 | glTF-Transform | https://gltf-transform.dev/ | Dedup, prune, quantize, meshopt, texture compression | Pinned 4.5.1; API used in `foundation/tools/assets/gltf.ts` |
| 16 | three.js GLTFLoader | https://threejs.org/docs/pages/GLTFLoader.html | Runtime loading and extension decoders | Pinned three 0.187.0 |
| 17 | three.js color management | https://threejs.org/manual/en/color-management.html | sRGB output, linear maps | Preview sets `SRGBColorSpace`, ACES tone mapping |
| 18 | Kenney Furniture Kit | https://kenney.nl/assets/furniture-kit | Potential CC0 furniture family | Host returned HTTP 403 to the acquisition client; no stable per-file URL. Not scraped |
| 19 | Kenney City Kit (Suburban) | https://kenney.nl/assets/city-kit-suburban | Potential CC0 house shells | Same 403 block |
| 20 | Quaternius | https://quaternius.com/ | Potential CC0 stylized nature | Client-side vendor delivery, no verified static URL |
| 21 | Japanese Town Pack 150 | https://ugokiya3.itch.io/japanese-town-pack-150 | Japanese storefront lead | itch.io session required; license/format unverified; not acquired |
| 22 | DPC Labs Japan Backstreet | https://dpclabs.itch.io/japan-backstreet | Japanese backstreet lead | itch.io delivery; redistribution terms unverified; not acquired |
| 23 | HanX Japan Town Pack | https://hanx-games.itch.io/low-poly-japan-town-pack | Low-poly Japanese town lead | No verified direct GLB URL; not acquired |
| 24 | Sketchfab | https://sketchfab.com/ | Candidate discovery | Account/API token required; per-model licenses; not acquired |
| 25 | Poly Pizza | https://poly.pizza/ | Candidate discovery | API key / account-gated downloads; not acquired |
| 26 | ambientCG | https://ambientcg.com/ | CC0 tiling materials | ZIP sets noted as a Phase B lead; not acquired in R03 |
| 27 | Playwright screenshots | https://playwright.dev/docs/screenshots | Real browser capture | Pinned playwright-core 1.65.2, Edge channel |
| 28 | Playwright visual comparisons | https://playwright.dev/docs/test-snapshots | Image comparison caution | We measure per-run stability; no cross-host pixel threshold |

## Embedding policy

Only entries whose license registry grants browser embedding may be served. Poly Haven CC0 and
Khronos CC BY 4.0 qualify with the recorded credit. Custom test grants, NC/ND material and
account-gated or unverified downloads do not.
