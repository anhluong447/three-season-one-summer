# Legacy provenance audit — R00.01 / R00.02

**Published source preservation: PASS. Gameplay migration authority: NEEDS_REVIEW.** The published build at `b449855c191d1ac860d5cccf984cb38e6ec15dba:index.html` is an exact, nonexecuting rebuild from that revision’s modular source. It is the immutable oracle for the **published revision**, not a substitute for the older V1 behavior specified in the Phase A brief. The owner must choose which revision governs each migration/parity gate before changing game rules or save behavior. Retain both oracles until that decision is recorded.

## What this checkout contains

| Artifact | Bytes | JSON records | Scripts | Provenance |
| --- | ---: | ---: | ---: | --- |
| `index.html` at `b449855c…` | 5,409,153 | 69 | 40 | Git blob; checkout copy byte-identical at audit |
| `index.html` at `b9ca21c52981…` | 5,407,910 | 69 | 40 | Earlier Git-published build, before source and UI localization commit `47bae0960d8c…` |
| `Three Seasons_ One Summer.html`, `Three_Seasons_One_Summer.html` | 5,407,915 each | 69 | 40 | Local, untracked; byte-identical to one another and equal to `b9ca21c52981…:index.html` after CRLF normalization |
| `Three Seasons_ One Summer.html.pre_overhaul_bak` | 1,761,090 | 48 | 30 | Local V1 historical candidate; 7,293 LF/CRLF line breaks match the size and line count described in the brief |
| `Three Seasons_ One Summer.html.bak` | 1,505,879 | 48 | 30 | Separate local V1 artifact, not byte- or data-identical to the pre-overhaul copy |

[Preservation pointers](../legacy/original/pointers.json) identify the immutable published Git blob and pin each historical local artifact to its raw SHA-256. The backups were neither copied nor rewritten. The historical pointers do **not** fetch content from Git: a fresh clone needs the original backup from the owner or a separately preserved archive, verified against its pointer. An unavailable or checksum-mismatched backup is not a valid V1 oracle.

The pinned source consists of the tracked `data/`, `js/`, `vendor/`, build templates/tools and test files. The [source report](../reports/phase-a/r00/source-manifest.provenance.json) inventories 144 scoped blobs (including `index.html`, `LICENSE` and `README.md`), with raw SHA-256, size, Git object ID and separate worktree fingerprints. The builder adds embedded art first, then `data.bundle.js`, then 38 paths in `tools/modules.json` order, including the vendor script. `js/main.js` documents `?live`; on HTTP(S) it first fetches `data.manifest.json` and then `data/` JSON. No live manifest was found in the checkout or pinned file history. The existing `tests/harness.js` instead loads `data/` directly and takes its core script order from `tools/modules.json`. The live URL and tests were not run in this audit.

The pinned source/build comparison passed byte-for-byte. The worktree render model agrees modulo line endings, but the checkout had a separate non-line-ending difference in `tools/build.js` at report generation. It is recorded as checkout `NEEDS_REVIEW`, not as a difference between the two immutable Git inputs. This audit did not alter or execute either builder, the game, or the HTML scripts. In particular, **do not use `node tools/build.js` as a verification command in the original checkout**: the pinned builder writes its target and also rewrites `Three Seasons_ One Summer.html`.

## Material differences

- The two untracked 69-record standalones match the earlier Git publication, not the newer source. Relative to the pinned source, `strings/ui.json` and `strings/vi.json` differ, as do `js/game/Render3D.js`, `js/game/UI.js`, and the HTML header. Module paths have the same order; the packed JSON insertion order differs, but `DataStore.loadFiles()` sorts paths, so the two loader path sets and orders match.
- In the pre-overhaul V1 snapshot, 30 JSON records equal the pinned source, 18 differ, and 21 are present only in the pinned source. The V1 map set has seven maps versus eleven in the published build (café, city, riverside and shrine are present only in the published build). The pinned source also has nine named JS paths absent from the snapshot, including relationship, promises, rival, rumor, memory, world-tick and NPC-schedule managers, plus renderer and portrait scripts. Many shared modules differ too. The [extraction report](../reports/phase-a/r00/extraction.provenance.json) records the first differing JSON pointer per changed file and exact script/body hashes and source comparisons.
- V1 `GameState.newGame()` sets Mira, Yuki and Rin’s affection to 70 after the forecast, and `stepSlot()` has an inline pull/threshold/decay rule using `window.TS`. Its saves are V1. The pinned V2 source initializes affection from `config.initialAffection` (0), saves V2 with a V1 migration path, and uses the newer relationship/rival state and world tick instead. These are code observations, not results from playing either revision. A V1 behavior baseline cannot be characterized by running V2 with V1 content.
- The two 48-record local backups match in 47 records and in all named script bodies after packaging trim and line-ending normalization. `strings/vi.json` is different (first differing pointer: `/ntr_mira.a.text`), and their HTML headers differ. Do not pick an artifact solely by its count or filename.

## Nonexecuting checks and limits

`parse5` identifies script, style, and comment spans using HTML5 tokenizer rules. The [extraction report](../reports/phase-a/r00/extraction.provenance.json) records zero-based half-open **byte** ranges and raw hashes, including each exact JSON value slice. A bounded strict JSON decoder reads only the expected inline `window.TS_DATA = <JSON>;` assignment. It rejects invalid UTF-8, duplicate decoded keys, unsafe or colliding paths, and extra executable code in the assignment. No script is evaluated, no URL fetched, and nothing is extracted into `data/` or `js/`. JSON value slices are split, independently parsed and reassembled; deep values, nested key/array order and effective sorted loader paths are checked. The exact pinned rebuild additionally covers the assembled markup, CSS, template and script order. Domain-level duplicate IDs and references belong to the separate R00.03 inventory, not to this raw-file comparison.

The published build has three inline styles, two HTML comments and no URL-bearing HTML attributes or CSS URL tokens observed. `vendor/three.min.js` is embedded; the source scans identify 24 image data-URI tokens in `EmbeddedArt.js` and four in `ExpressionPortraits.js`, and no configured external audio assets. These are static observations, not browser network or asset-license validation. README screenshot images are documentation, not game dependencies.

**R00.02 bulk recovery is not required for the published revision:** authoritative modular source already exists. No second copy or recovered tree was written. A historical consumer can read the pinned V1 HTML bytes with `parseLegacy(bytes, label)` from `tools/migration/extract-legacy.mjs`; it returns `data`, ordered `scripts` (with raw body, marker path and payload), styles, comments and precise slices of the original input. Those inputs are untrusted until pinned and reviewed; the extractor is not permission to run arbitrary downloaded scripts.

## Repeat the audit

From the repository root, on Node 24 with Git available:

```sh
npm --prefix tools/migration ci --ignore-scripts --no-audit --no-fund
npm --prefix tools/migration test
node tools/migration/audit-legacy.mjs --revision b449855c191d1ac860d5cccf984cb38e6ec15dba
```

The last command prints a new temporary report directory; an explicit `--out <new-directory>` also works and refuses an existing directory. The default command checks the pinned source and reports worktree discrepancies without modifying them. Add `--require-clean-source` to make a discrepancy in the audited checkout source fail the command. File-byte hashes in the Git baseline are independent of Git checkout newline conversion; checkout hashes and availability of local backups can differ. If the preexisting `source-manifest.json` and `extraction.json` reports are also present, use the linked `*.provenance.json` reports for this audit; the older files were left untouched.

PowerShell can verify the local V1 bytes without opening the page:

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath 'Three Seasons_ One Summer.html.pre_overhaul_bak'
Get-FileHash -Algorithm SHA256 -LiteralPath 'Three Seasons_ One Summer.html.bak'
```

Compare the output with `legacy/original/pointers.json`. `git rev-parse b449855c191d1ac860d5cccf984cb38e6ec15dba:index.html` must return the published blob ID recorded there. No browser or gameplay parity is implied by these checks.
