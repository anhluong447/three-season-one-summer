# THREE SEASONS: PROJECT RENAISSANCE
## PHASE A — MASTER EXECUTION PLAN

**Milestones:** R00 — Legacy Audit & Preservation; R01 — Clean Architecture Foundation; R02 — Gameplay Migration; R03 — CLI Asset R&D & Production Pipeline.

**Audience:** Coding agent / technical lead. **Execution mode:** Remote CLI, unattended within an active agent session, checkpoint-based. **Product:** Three Seasons: One Summer. **Architecture:** Clean Architecture, modular monolith, TypeScript strict, MVI for UI, asset-driven Stylized Anime 3D. **Status:** Implementation specification, not an implementation report.

---

# 0. MISSION BRIEF

The following plan is written in Vietnamese, with English identifiers for code, commands and deliverables. Follow it as an engineering contract. Do not mistake examples for existing APIs, measured performance or approved art assets.

## 0.1. Nhiệm vụ

Biến prototype hiện tại thành nền móng sản xuất game browser thực sự. Phase A phải giữ nguyên nội dung và gameplay có thể quan sát được, tách game rules khỏi DOM/WebGL, xây dựng quy trình build/test có thể tái lập, và chuẩn bị một thư viện asset phù hợp với phong cách Nostalgic Summer — Stylized Anime 3D. Phase B mới chịu trách nhiệm thay renderer chính, shader biển/bầu trời, dựng vertical slice Home và Town/Beach.

Không được dành toàn bộ Phase A cho việc chia thư mục và tạo class rỗng. Kết quả phải chạy được, có bằng chứng kiểm chứng, có khả năng rollback. Không cần hoàn thành model nhân vật gốc hay tất cả scene trong Phase A.

## 0.2. Hard constraints — tuyệt đối tuân thủ

1. CLI-first. Không cài Blender, Unity, Unreal, Godot, VRoid Studio hoặc yêu cầu GUI. Không mở GUI tương tác để hoàn thành một task bắt buộc. Browser headless và preview HTML chạy qua local server được phép.
2. Không mua asset, không đăng ký tài khoản, không sử dụng paid API, không nhập credential, không vượt access control. Nguồn cần đăng nhập hoặc thanh toán → ghi vào candidate list và tìm phương án hợp lệ khác.
3. Không thực hiện `git reset --hard`, xóa file của người dùng, ghi đè worktree đang có thay đổi, force push, publish production, hay thao tác phá hủy dữ liệu. Không commit secret hoặc tải dữ liệu người dùng lên bên ngoài.
4. Không sửa story, balance, dialogue, language, ending, NPC schedule, minigame rules, affection, economy hay save format một cách âm thầm. Bug cũ phải có hồ sơ riêng, không tự tiện fix trong migration.
5. Không rewrite big bang. Migrate theo behavior slice, test legacy trước, đối chiếu mới/cũ, tích hợp adapter, có checkpoint rollback.
6. Không sử dụng `window.TS` làm kiến trúc mới. Chỉ cho phép bridge cô lập, có danh sách ngoại lệ và kế hoạch xóa. Không sao chép toàn bộ legacy vào `domain/` rồi gọi đó là Clean Architecture.
7. Không bắt Domain biết Three.js, DOM, browser, localStorage, fetch, file system, timer thực, asset URL hay audio. Không để Application import concrete adapters. Không giấu global state dưới tên service singleton.
8. Không tạo framework game tổng quát, ECS, microservice, physics engine, monorepo nhiều package hay DI framework nếu chưa có nhu cầu. Tối ưu cho game này.
9. Không lấy model từ game thương mại, asset rip, logo/nhân vật có quyền sử dụng không rõ, hoặc nội dung CC-NC/ND không phù hợp với distribution dự kiến. Không coi asset miễn phí tải xuống là asset được quyền phát hành.
10. Không biến việc thiếu asset thành cớ nhồi primitive vào production art. Primitive cho debug collider, blockout, terrain mesh, fixture kiểm thử và procedural geometry có chủ đích vẫn được phép.
11. Không fake benchmark, screenshot, test result, source URL, license, warning count hoặc feature coverage. Không cập nhật golden snapshot chỉ để làm xanh test.
12. Không lấy FPS của SwiftShader/software renderer để tuyên bố hiệu năng GPU thật. Không coi một browser launch thành công là chứng minh WebGL2 hoạt động.
13. Không nâng cấp Three.js legacy r128 bằng cách sửa vài import rồi chạy game cũ với engine mới. Giữ engine cũ trong compatibility runtime, engine mới tách biệt ở preview/R04.
14. Không giữ single HTML là source of truth. Dev dùng source modules; artifact static web chạy qua HTTP(S). Single HTML nếu cần là optional distribution sau này.
15. Không làm R04–R11 ngoài scope, ngoại trừ preview harness tối thiểu cần để nghiệm thu R03. Không đưa render prototype vào gameplay mainline.

## 0.3. Scope và kết quả mong đợi

| Milestone | Deliverables thực tế | Exit gate |
|---|---|---|
| R00 | Source inventory, recovery nếu cần, content baseline, runnable legacy oracle, fixture save, characterization tests | Có oracle thật, biết hành vi nào đang được giữ; không mất source |
| R01 | TypeScript + Vite + CI/local verification, dependency rules, DI, domain/application contracts, UI bridge | Build chạy, import rules enforce được, legacy vẫn playable |
| R02 | Pure headless gameplay engine, migration các feature, V1 save compatibility, UI/runtime bridge | Differential regression PASS cho behavior đã baseline; không có core dual-write |
| R03 | Art Bible, asset catalogue, license review, CLI ingest/validate/normalize/optimize, browser previews | Asset thật, provenance rõ, visual evidence và runtime compatibility, handoff Phase B |

Phase A có thể đạt trạng thái **engineering-ready, visual approval pending** nếu người dùng chưa thể xem screenshot. Không được gọi là full visual acceptance. Nếu WebGL không khả dụng, báo `BLOCKED` riêng cho các task cần WebGL; vẫn hoàn thành việc có thể làm headless. Không đánh tráo thành screenshot 2D.

# 1. BASELINE SOURCE — VERIFIED FACTS & CAVEATS

Nguồn tham chiếu đã kiểm tra: `Three Seasons_ One Summer.html` trong project, khoảng 1.7 MB, 7.293 dòng. Agent phải đối chiếu lại hash và revision ở máy remote. Nếu repository gốc khác HTML, lập diff và xác định revision chuẩn trước khi migrate. Không giả định HTML là source mới nhất.

HTML có `window.TS_DATA` chứa 48 JSON records (mỗi key là relative file path), 30 script markers gồm data bundle, vendor và source modules. Dữ liệu không phải chỉ có story; nó là source của config, map, gameplay và localization. Các script theo IIFE dựa trên `window` hoặc `globalThis`; core được thiết kế để có thể chạy trong Node VM. Không mặc định tất cả script đều DOM-free.

## 1.1. Inventory đã kiểm tra

- `config.json`, `activities.json`, `ambient.json`, `art.json`, `collectibles.json`, `decor.json`, `journal.json`, `shops.json`, `tiles.json`, `villagers.json`.
- `characters/{mira,rin,yuki}.json`, `schedules/{mira,rin,yuki}.json`.
- 8 dialogue files: `group`, `random`, `mira_story`, `mira_talk`, `rin_story`, `rin_talk`, `yuki_story`, `yuki_talk`.
- 5 event files: `group`, `random`, `mira`, `rin`, `yuki`.
- 4 ending files: `mira`, `rin`, `yuki`, `shared`.
- `items/gifts.json`; `strings/ui.json`, `strings/vi.json`.
- 7 maps: `home`, `square`, `beach`, `library`, `hotel`, `arcade`, `rooftop`.
- 5 minigames: `race`, `quiz`, `piano`, `fishing`, `cooking`.

Config baseline: 30 days, day 1, weekday index 0, start money 40, start map home, stat cap 10, thresholds [0,30,65], gift deltas love 8 / like 4 / neutral 1 / dislike -4, weather sunny 0.50 / cloudy 0.28 / rain 0.22, forced sunny days 10/20/30, legacy tile 32 pixels, confession minimum day 10. Do not infer all event requirements from these config values; read actual conditions.

**Critical compatibility traps:**

- `GameState.defaults()` sets heroine affection to zero; `newGame()` explicitly sets `mira`, `yuki`, `rin` to 70 after forecast generation. Preserve actual initial state 70, not the apparently intended default zero.
- `GameState.stepSlot()` includes an inline rival/pull/decay patch using `window.TS`, `knowledge.pull`, flags `lost_`, `pullcut_`, `near_`, `rival_`, and an empty catch. This runs differently if `window` is absent. Legacy oracle must supply a browser-compatible `window` alias in a VM where needed and compare with real browser behavior. Do not erase the rule or accidentally benchmark its silent failure. Extract into a named rule with parity tests in R02.
- `RNG` is Mulberry32-style, with signed 32-bit intermediate state and unsigned persisted state. `seed >>> 0 || 1` matters. Forecast covers days 1..31 and forced weather branches can skip RNG draws. Preserve call order.
- `Events.roll()` uses an event/day/slot hash, not game RNG. Event marking occurs at start. Preserve once, cooldown, chance, per-day random restriction, priority and tie order.
- `Data.loadFiles()` sorts paths, merges records, attaches `_file`, `_k`, `id` and computes derived map data. Do not serialize enriched runtime records back into original content by mistake. Locale fallback and sorting matter.
- `Conditions.check()` supports recursive trees, coercion, paths, `in`, `!in`, truthiness, right-hand path comparisons. Some malformed shapes are permissive; characterize them rather than silently changing behavior.
- `Flow._onEnd()` completes journal/event, captures costs and pending commands, resets pending, performs teleport first, resolves ending/finale, otherwise advances slots. `_advance()` refreshes NPCs, emits slot step, autosaves on new day, then checks forced event; stops at forced/ending. Preserve precise ordering and any remaining-cost semantics from actual code.
- `Flow.snapshot()` returns null; `afterLoad()` resets pending, aborts active dialogue and refreshes NPCs. Do not invent mid-dialogue restore semantics in V1 compatibility.
- `SaveManager` key `threeSeasons.save.{auto|1|2|3}`; payload `{meta,state,flowLocation}`; meta.version=1, savedAt, name, day, slot, localized place, hearts. `GameState.serialize()` includes rngState. Legacy load checks state, not strict schema/version. Characterize tolerant behavior and distinguish safety hardening from parity.
- `main.js` sets title/intro, initial journal, UI freeze, `loadSlot()` checks forced event on load. A test calling only `Flow.newGame()` is not equivalent to starting a game through the UI. Test both layers.
- `World` mixes movement, focus, interaction, render, UI effects; `Living` mixes ambient sim/visuals; `Collect` combines collectibles and photo capture; `MiniGames` combines timers/DOM/input/result rules. Do not move whole files wholesale into Domain.
- Current 3D renderer `TS.R3D` uses Three.js r128, reuses R25 prepared data, outputs through a Canvas 2D stage, has fallback behavior. This is a legacy baseline, not a renderer target.
- Nonseeded `Math.random()` occurs in minigames and visual/audio effects. Preserve distribution/order where material; inject separate RNG streams in new code. Do not mix cosmetic RNG into saved gameplay RNG.

## 1.2. Module inventory (verify source paths, not guesses)

| Original module | Destination / approach |
|---|---|
| `js/core/util.js` | Pure RNG/value helpers; event dispatch, logger and storage split into ports/adapters |
| `Strings.js` | Pure localization lookup + locale repository; DOM formatting in presentation |
| `Conditions.js` | `domain/rules/conditions` parser/evaluator |
| `DataStore.js` | `data/content` loader/mapper/index + immutable catalogs |
| `GameState.js` | `domain/session`, `domain/time`, `domain/player`, `domain/relationship` |
| `AffectionManager.js` | `domain/relationship` rules |
| `Effects.js` | `domain/rules/effects` parser + application command executor |
| `DialogueManager.js` | `domain/dialogue` state machine + application orchestration |
| `EventManager.js` | `domain/events` eligibility/order/marking |
| `SaveManager.js` | `application/ports/SaveRepository`, `data/save`, storage adapter |
| `EndingManager.js` | `domain/endings` resolver, localized display in application/presentation |
| `AudioManager.js` | `infrastructure/audio`, presentation settings and cues (keep legacy bridge) |
| `Flow.js` | application game commands, settlement, schedules, villagers, services |
| `Art.js`, `Anime.js` | legacy presentation only; preserve until Phase B |
| `Render25.js`, `Models.js`, `Render3D.js` | legacy presentation only, not domain; freeze |
| `FirstPerson.js`, `Input.js` | input/camera adapters; extract gameplay movement/collision contract |
| `Living.js` | separate gameplay-relevant NPC state from ambient visual animation |
| `Collect.js` | collectible/photo metadata rules vs image/canvas adapter |
| `FX.js` | presentation VFX only |
| `World.js` | world use cases, pure map queries, legacy renderer bridge |
| `UI.js`, `Screens.js` | presentation MVI state/controller bridge; preserve existing views |
| `MiniGames.js` | pure scoring/state/result rules + legacy or new input/timer view adapters |
| `js/main.js` | composition root + legacy bridge lifecycle |

Map ID and anchors/spawns must remain stable. Examples: `home/start`, `home/from_square`, `beach/track`, `beach/pavilion`, `beach/shore`, `beach/stall`, `library/desk`, `library/nook`, `library/tea_table`, `library/from_rooftop`, `rooftop/bench`, `square/fountain`, `square/bench`, `square/festival`, `hotel/gazebo`, `hotel/piano_room`, `hotel/lawn`, `arcade/cabinet`, `arcade/food_stall`, `arcade/street`. These are examples, not a complete link list. Automatically generate exhaustive registry and validate all references.

# 2. EXECUTION PROTOCOL & REMOTE CLI PREFLIGHT

## 2.1. Task lifecycle

For each task: READ → PLAN small diff → write characterization/contract test → implement → run focused tests → run milestone gate → inspect diff → update report → checkpoint. Keep tasks small enough to diagnose. Parallelize only independent tasks in separate worktrees or non-overlapping paths; integrate in dependency order. Do not launch indefinite loops or duplicate agents rewriting the same files.

Status vocabulary: `NOT_STARTED`, `IN_PROGRESS`, `PASS`, `FAIL`, `BLOCKED`, `DEFERRED`, `NEEDS_REVIEW`. `PASS` means executed and evidenced. A skipped test is not a pass. Record test ID, exact command, exit code, report path, environment, timestamp, baseline revision and current revision.

On failure: retain logs; reduce to minimal reproduction; identify first divergent input/step; fix implementation, not expected output. If repeated failure after 3 materially different attempts, stop that task, document hypothesis/evidence/next options, proceed only with nondependent tasks. No endless self-debug loops.

## 2.2. Remote audit (A-ENV-01)

Read-only first; detect OS/shell and adapt commands. POSIX examples:

```sh
pwd
ls -la
git status --short --branch
git rev-parse HEAD
node --version
npm --version
command -v chromium || command -v chromium-browser || command -v google-chrome || true
df -h .
```

Also inspect available memory, CPU, permissions, lockfiles, existing scripts, supported package manager, network reachability to npm registry and asset hosts, browser install location, local port access. Windows alternatives: `Get-Location`, `Get-Command`, `Get-PSDrive`, `Get-CimInstance` when available; use existing shell and no admin requirement.

- Establish project root and exact source. If git not available, immutable copy plus SHA-256 manifest. Never initialize inside a wrong directory or overwrite existing repo.
- Use compatible supported Node LTS version already present or install locally only if necessary and authorized; document versions from actual runtime. Respect existing lockfile. Use `npm ci` if npm project and lockfile match; do not change package managers unnecessarily.
- Do not install full OS package sets, Docker images, system drivers, or all browsers. Reuse available Chromium if compatible with pinned Playwright; otherwise evaluate a single headless Chromium installation (e.g. `npx playwright install chromium --only-shell` if supported by pinned version) with free-space and permission checks. The headless shell is not guaranteed to support WebGL on every host; probe.
- Run WebGL2 probe with `canvas.getContext('webgl2')`, actual draw/readPixels or screenshot, renderer vendor string if exposed, backend flags, extension support. Record if SwiftShader/software, GPU, unknown, unavailable. Never disable sandbox as default. Do not change host GPU settings.
- Check HTTP(S) loopback serving, browser network requests and `file://` behavior separately. Bind local development server to loopback; remote access through existing secure tunnel, not public port exposure.
- Proposed initial storage guard: aim for no more than 300 MiB of acquired source asset archives for R03 and 60 MiB optimized prototype environment assets. These are project budgets, not total disk limits or measured usage. Check disk first; stop and report before exceeding them. Dependencies/browser caches accounted separately. No arbitrary multi-GB downloads.

Output `reports/phase-a/env.json`, `docs/ENVIRONMENT.md`, `reports/phase-a/preflight.md` with explicit limitations. Do not expose credentials, environment secrets or user paths unnecessarily.

## 2.3. Git and checkpoints (A-GIT-01)

- Record HEAD and dirty diff. Do not commit user changes as your own; isolate work via permitted branch/worktree or new sibling directory. Suggested branch `renaissance/phase-a` only when git context permits.
- Legacy snapshot immutable: file hash, source tree hashes, recovery report, exact baseline revision. Track manifests in git; large binaries per repo policy and storage constraints; do not create unnecessary multiple copies.
- Suggested checkpoints: `A-R00-baseline`, `A-R01-foundation`, `A-R02-core`, `A-R02-flow`, `A-R02-world-minigames`, `A-R02-parity`, `A-R03-assets`, `A-R03-preview`. Use local commits if allowed; never push unless asked.
- Every checkpoint includes status, failing/blocked tests, known differences, rollback instructions (non-destructive checkout of separate worktree or revert commit). Record whether changes are staged/committed.

# 3. R00 — LEGACY ARCHAEOLOGY & PRESERVATION

**Goal:** establish source of truth, runnable oracle and behavior baseline before modifying game rules.

## R00.01 — Locate original source and establish provenance

Search repository structure, package/build tools, `index.html`, `/data`, `/js`, `tools/build.js`, existing test scripts, `data.manifest.json`, version history. HTML mentions data bundle and live `?live` loading. Those comments are evidence of an original workflow, not proof those files are available. If original repository exists, compare generated HTML and JSON semantically; do not overwrite more recent source with older bundle. Produce `docs/LEGACY_AUDIT.md`, `reports/phase-a/r00/source-manifest.json` with file paths, hashes, sizes, module load order, asset dependencies and provenance.

## R00.02 — Recover source if HTML is the only artifact

Write `tools/migration/extract-legacy.mjs` (or equivalent) using an HTML parser that preserves raw script text/offsets. Enumerate script blocks and comments. Recover vendor, CSS, DOM markup and source JS separately, reconstruct `data/` from exact `TS_DATA` object. JSON extraction must not execute arbitrary downloaded HTML; parse expected JSON assignment with a bounded parser/strict JSON.parse. Reject path traversal and duplicate paths. Preserve UTF-8, Unicode, localization keys and ordering where meaningful. Avoid naive regex splitting of JavaScript braces or `</script>` in strings; HTML parser should match actual document semantics.

Output `legacy/original/` immutable HTML or pointer + checksum; `legacy/recovered/` reconstructed files (or original source snapshot), `reports/.../extraction.json`, `data/` from authoritative source. Round-trip build or equivalent runner must load same records, in same effective order, with semantic deep equality. Assert 48 records only for the verified supplied HTML revision; if source differs, report actual numbers. Do not count script markers or filename guesses as proof of correct extraction.

Validation: no missing/duplicate IDs silently overwritten; parse errors clearly reported; no replacement characters introduced; verify exact raw JSON values including dialogue text/translation. `legacy` is an oracle, not the architecture of new product.

## R00.03 — Content audit

Build `tools/content/inventory` and `validate` (scripts names can differ if documented). Index all files: character IDs/order, map ID/rows/tiles, spawn/anchor/hotspot/transition, item ID, journal, activity, shop, minigame, event, ending, dialogue ID/node ID, strings, condition and effect references, villagers, collectible sets/photo subjects, decor and audio/art paths. Compare full content hash. Report counts rather than hardcode guessed counts. Detect duplicate identifiers before merges; detect unresolved references, invalid rows, missing map/anchor, dangling dialogue edges, invalid condition/effect grammar, missing locales (distinguish intentional fallback), unreachable nodes as diagnostic (not necessarily error), cycles where intentional. Existing warnings recorded as baseline; new warnings block. Preserve raw source data separately from runtime indexes with `_k` / `_file` derived metadata.

Graph outputs: map transitions (including rooftop/library links), dialogue graph edge summary, event triggers and dependencies, save fields and version. Use JSON + Markdown, optionally DOT/Mermaid; do not require GUI graph tools.

## R00.04 — Legacy runtime oracle

Build VM harness loading core scripts in original order. Provide isolated context per session, `window` alias to the sandbox global for browser-only rule compatibility (check against actual browser), deterministic fake clock, storage adapter/in-memory storage, warnings capture, controlled RNG, and no external network. Core includes `util`, `Strings`, `Conditions`, `DataStore`, `GameState`, `AffectionManager`, `Effects`, `DialogueManager`, `EventManager`, `SaveManager`, `EndingManager`, `Flow` in correct order from source; avoid loading real browser-only audio/render in headless. Do not stub gameplay logic. Record all stubs; if oracle uses a stub for a gameplay-relevant dependency, compare with browser or mark that scenario unverified.

Expose test-only interface: `createLegacySession(content, seed, clock, storage)`, `dispatch(command)`, `snapshot()`, `getView()`, `getWarnings()`, `exportSave(slot)`, `importSave(payload)`, `drainEvents()`, `dispose()`. Adapter maps actual TS APIs; must not invent semantics or mutate production code. `snapshot` includes state, current dialogue/node/options, pending flow, location, NPC resolution, settlement steps, event log and RNG state as relevant. `Flow.snapshot()` itself is null; oracle diagnostic snapshot is not the V1 payload.

Browser oracle: serve exact original legacy HTML; headless open title, start via UI, finish intro, inspect HUD, movement, interaction, save/load and minigames. Exercise real user inputs, not only `evaluate` to force flags. For advanced routes use explicit test harness setup, identify as fixture-based and separate from natural play. Capture `pageerror`, console, requests, renderer mode, resolution, screenshots. Legacy uses fallback; record actual chosen mode per run. If browser or WebGL unavailable, mark screenshot/3D-specific checks blocked, run headless oracle anyway. Do not claim browser parity if not exercised.

## R00.05 — Characterization suite (minimum matrix)

Write tests against legacy **before** the new implementation. Fixtures and expected values come from actual output; these rows define behaviors to exercise. Some require explicit state setup. Each scenario records whether reachable through natural play, synthetic fixture or browser.

| ID | Scenario | Assert |
|---|---|---|
| C001 | New game seeds 1, 42, 123456, 0, boundary 32-bit values | defaults, actual aff=70, name trim/14 char, initial map/spawn, RNG state |
| C002 | Start via `main.newGame` vs Flow only | initial journal, intro, state/slot, freeze and cue contract |
| C003 | Forecast for days 1–31 | same seed → same forecast; forced days 10/20/30; save/load state |
| C004 | Four slots, midnight, day 30/31 | slot/day/weekday, playSlots, ending and reset counters |
| C005 | Rival/pull at thresholds 3/6, decay at day>=4 | knowledge.pull, flags, lost heroine skip, talk/gift/pullcut, -3 affection and clamp; browser vs VM |
| C006 | Condition grammar and coercion | nested AND/OR/NOT, null/empty, `in/!in`, right-side path, missing variable and invalid syntax |
| C007 | Effect parser / execution | every opcode actually present in source/data; unknown input warnings; order of mutations |
| C008 | Affection threshold boundaries 0/29/30/64/65/99/100 | stage, hearts, delta, repeat-talk halving, tag weights rounding |
| C009 | Gifts love/like/neutral/dislike | precedence ID vs tags, inventory consumed, limit/counters, affection, knowledge, reaction |
| C010 | Money/stat/inventory/journal | caps, insufficient funds/items, deduplication, negative/zero boundaries based on legacy |
| C011 | NPC schedule all days/slots/weather fixtures | rule priority, anchor lookup, occupancy fallback, sightings/known schedule |
| C012 | Talk selection and special menu | story/meet override, repeat choice, idle line, eligibility, pending cost |
| C013 | Dialogue state machine | start/advance/choice, locked choice/hint, branch/node effects, localization tokens, end/abort |
| C014 | Minigame dialogue handoff | request payload, win/loss/result effects, continue/abort, duplicate callback |
| C015 | Events meet/menu/enter/forced | trigger, presence, priority, eligibility, once/cooldown, event mark at start |
| C016 | Deterministic random event | event hash roll, same slot reload, one random event/day rule, chance boundary |
| C017 | Flow settlement | event completion/journal, pending reset, teleport, slots, autosave and forced/ending order |
| C018 | Forced teleport / interruption | stop advancing after forced, dueForced on load, beginForced exact target |
| C019 | Outing/activity/shop/rest/sleep | available vs unavailable, costs, stat/item changes, slot costs, time advance |
| C020 | Villager chat/friendship/gift/favor/gossip | gates, daily/repeat behavior, flags, known info, rewards |
| C021 | All map transitions | source map → target spawn; grid coordinates; collision and focus priority |
| C022 | Hotspot and interaction | cond/slot/alwaysShow, entity/hotspot/transition ordering, freeze/block |
| C023 | Collectible pickup | visibility, duplicate prevention, inventory/journal/flags if used, set progress |
| C024 | Photo capture/album | subject eligibility, metadata, duplicate/cap/delete semantics; canvas capture separate |
| C025 | Race | reaction boundary, opponent seeded/test-controlled randomness, result payload, timeout |
| C026 | Quiz | question/order handling, correct answer mapping, scoring and result |
| C027 | Piano | note input, timing, scoring, cancellation |
| C028 | Fishing | cast/wait/strike/catch, fish weights, zone, reward, cleanup |
| C029 | Cooking | recipe step, timing, intellect bonus, result and cleanup |
| C030 | Endings | evaluate priority/order, condition matches, fallback, localized epilogue and explicit ending |
| C031 | V1 save all slots | meta/state/flowLocation, load, list, remove, auto, missing/corrupt, no RNG drift |
| C032 | V1 partial state | missing/extra fields, partial stats/location/knowledge, missing forecast, defaults |
| C033 | Locale EN/VI | fallback, interpolation, dialogue/node/options, journal and save metadata |
| C034 | UI smoke | title, new game, dialogue, HUD, phone, settings, inventory, map, album, title return |
| C035 | Input and mode | keyboard/pointer/touch if present, FP/2.5D/3D setting, pause/freeze, no action leakage |
| C036 | Two independent sessions | state, RNG, warnings and listeners isolated; new engine must support even if old oracle uses VM contexts |
| C037 | Long run | 30-day route through rest/activity/dialogue/events; terminal state, no infinite settlement |

For random/timing minigames use scripted input, fake clock and controlled random sequence. Do not pretend same seed alone reproduces Math.random. Browser harness must document controlled clock/RNG overrides and not affect production. Generate case coverage for real opcode/condition/ending IDs; do not assume all cases above pass without running. Existing defects: `KNOWN_LEGACY_ISSUES.md` with reproduction, severity, impact, policy `PRESERVE` / `SAFETY_HARDENING_REVIEW` / `FIX_LATER`; approved differences must have tests and owner decision. No hidden blanket exclusions.

## R00.06 — Save fixtures and baseline reports

Create synthetic V1 fixtures through oracle, not manually invented payloads: fresh, middle game, rival flags, event/knowledge/collected/photo state, end game, each manual slot + auto; variants with missing fields, corrupt JSON, invalid shape, unknown fields, no forecast. Include seed, actions, original raw payload, expected loaded state and hash. Use fake player name and no user data. Limit sample photo sizes; preserve shape if image data is stored. Fixture generation command must be repeatable.

Produce `reports/phase-a/r00/baseline.json`, `cases.json`, `warnings.json`, `content-inventory.json`, `fixture-manifest.json`, screenshots if available, `docs/FEATURE_INVENTORY.md`, `MIGRATION_MAP.md`, `SAVE_COMPATIBILITY.md`, `KNOWN_LEGACY_ISSUES.md`. Run baseline twice in isolated environment; deterministic cases must match. Nondeterministic differences labeled and controlled before new parity comparison.

### R00 exit gate

- Source revision and source/data hashes established; original untouched.
- Every original feature has inventory row, target owner and test plan.
- Oracle can boot core, create game and advance state; browser proof or explicit environment blocker.
- Characterization suite covers core behavior and identifies unsupported/unverified cases; golden files trace to real run.
- V1 fixtures and restore behavior captured; baseline known warnings not silently ignored.
- No R02 rewrite begins until R00 gate passes for relevant feature. Browser-only blockers do not forbid isolated core work but block full parity signoff.

# 4. R01 — CLEAN ARCHITECTURE FOUNDATION

## R01.01 — Architecture Decision Records

Write concise ADRs with alternatives, tradeoff, implementation and revisit trigger:

- ADR-001 modular monolith vs monorepo; feature-oriented modules within layers, no package explosion.
- ADR-002 strict TypeScript and supported pinned toolchain.
- ADR-003 dependency rule; ports in Application, pure rules in Domain.
- ADR-004 single session writer and command transaction/settlement boundaries.
- ADR-005 deterministic simulation vs frame-based render; slot clock independent of FPS.
- ADR-006 legacy strangler migration and separate legacy/new renderer runtime.
- ADR-007 save V1 read compatibility and new storage namespace/version policy.
- ADR-008 game grid vs world-meter coordinates and mapping contract.
- ADR-009 MVI UI; render state excluded from global store.
- ADR-010 CLI asset production and licensing model.
- ADR-011 static build, no runtime CDN, offline verification deferred to release.

## R01.02 — Project structure (proposed; create only used modules)

```text
three-seasons/
  src/
    domain/
      shared/            # IDs, pure result/validation, RNG algorithm
      session/           # persistent model; pure state transitions
      time/              # day/slot, forecast
      rules/             # conditions/effects syntax, pure evaluation
      relationship/      # affection, rival, gifting eligibility
      inventory/         # money, items, stat rules
      dialogue/          # dialogue state machine
      events/            # eligibility, priority, event history
      world/             # grid, map queries, interaction rules
      villagers/         # friendship, favor, gossip rules
      collectibles/      # collectible and photo metadata rules
      minigames/         # pure game logic and results
      endings/
    application/
      ports/             # content/save/clock/random/log/capture interfaces
      session/           # owned game session, command dispatcher
      usecases/          # feature commands/queries; orchestrate domains
      settlement/        # event, dialogue, slot/teleport/ending sequencing
      world/             # NPC resolver and gameplay-facing movement adapter
    data/
      content/           # parse/validate/index/mapper
      save/              # codec/version/migrations/repository
      localization/
    presentation/
      legacy/            # restricted compatibility bridge and existing views
      game/              # controller/snapshot mapper
      input/
      ui/                # typed intent/store/view state, DOM adapter
      rendering/         # ports/legacy facade only in Phase A
    infrastructure/
      browser/           # storage/clock/keyboard/RAF
      assets/            # registry loader, preview runtime adapter
      diagnostics/       # logging/reporting
      audio/             # browser adapter, legacy cues
    bootstrap/           # composition root, explicit injection
    main.ts
  data/                  # authored gameplay JSON, not GLB scene files
  legacy/                # immutable original/recovered source/oracle
  art/
    references/          # link records, locally permitted refs only
    manifests/           # candidates, approved assets, license ledger
    source-assets/       # source cache per storage policy
    scene-definitions/   # Phase B interface fixtures, no full scene production
  public/assets/         # approved runtime assets only
  tools/
    migration/
    content/
    oracle/
    asset-pipeline/
    preview/
  tests/
    architecture/
    characterization/
    domain/
    application/
    data/
    parity/
    integration/
    e2e/
    assets/
    fixtures/
  docs/adr/
  reports/phase-a/
  index.html
  package.json
  tsconfig.json
  vite.config.ts
```

Domain should use no external dependency except justified pure libraries. Avoid arbitrary `BaseRepository`, `BaseUseCase`, event buses for everything or inheritance hierarchies. Types should describe real game concepts, not speculative future mechanics.

## R01.03 — Dependency contract

```text
bootstrap  ---> presentation, data, infrastructure, application, domain
presentation --> application/public, domain/public (read-only types/rules as appropriate)
data ----------> application/ports, domain/public
infrastructure -> application/ports, domain/public as needed
application ---> domain/public
 domain --------> domain only
```

A composition root assembles concrete objects. Presentation may use Three.js, DOM, audio APIs through adapters; never writes persisted gameplay state directly. Data does not import presentation. Infrastructure does not reach into application internals. Adapter-to-adapter dependencies need explicit direction and justification (e.g. storage implementation injected into repository rather than repository importing browser singleton).

Enforce with dependency-cruiser/ESLint restrictions or equivalent static checks; paths resolve aliases; include dynamic import/re-export/type-only imports policies. Domain tsconfig `lib` excludes DOM, `types` excludes Node; Application compile target similarly. Add AST/restricted-global rules for `window`, `document`, `localStorage`, `fetch`, `performance`, `Date.now`, `Math.random`, `requestAnimationFrame`, `setTimeout`, `process`, `globalThis` where platform coupling prohibited. Pure `Date` parsing only if needed and controlled. No `eval` or `new Function` for conditions/effects. No circular dependency between feature internals. Exceptions only in `presentation/legacy`/test tooling; machine-readable allowlist and removal task. Negative fixture test deliberately violates boundary and must fail; do not merely test current graph has zero violations.

## R01.04 — Build and toolchain

- Pin supported versions of TypeScript, Vite, Vitest, Playwright, Three.js (modern only for preview/Phase B); existing r128 vendor stays isolated. Add Zod or custom runtime validation, glTF Transform CLI/API, dependency-cruiser only when useful. Minimal Node LTS and package manager declared; lockfile committed if allowed.
- Strict TS (`strict`, `noUncheckedIndexedAccess`, `useUnknownInCatchVariables`; `exactOptionalPropertyTypes` if suitable and documented); prohibit unbounded any and unsafe casts for new code. `allowJs` only isolated legacy adapter, not permanent core loophole. Separate DOM-free typecheck config for inner layers.
- Vite entrypoints: new game shell with compatibility views, immutable legacy reference (separate route/served artifact), asset preview page isolated from main game. Do not bundle both full renderers on every production startup. Development debug hooks disabled in production.
- Commands documented and real: `npm run dev`, `build`, `typecheck`, `lint`, `test`, `test:architecture`, `test:legacy`, `test:parity`, `test:e2e`, `content:validate`, `verify:phase-a`, asset scripts. A wrapper is not enough; test commands must return nonzero on failure. E2E separate when browser unavailable.
- No runtime CDN. Asset/decoder paths relative to deployment base; all allowed resources served local. Test production build with Vite preview/static server and network blocked for nonlocal requests. Offline fresh-start/file:// support not promised by Phase A. Retain legacy portable HTML separately.
- CI workflow if existing repo supports; otherwise reproducible local commands. Do not change user CI secrets. Keep unit tests fast, no network calls; asset acquisition is separate opt-in CLI step. Record OS/node/browser versions.

## R01.05 — Domain and application contracts

Illustrative types; align with real source fields. Preserve legacy string IDs and slot index at boundary; no magic conversion.

```ts
export type HeroineId = 'mira' | 'yuki' | 'rin';
export type Slot = 'morning' | 'afternoon' | 'evening' | 'night';
export type SlotIndex = 0 | 1 | 2 | 3;
export type Weather = 'sunny' | 'cloudy' | 'rain';
export interface GridLocation {
  readonly map: string; readonly x: number; readonly y: number;
  readonly dir: 'up' | 'down' | 'left' | 'right';
}
export interface RandomSource {
  next(): number;
  getState(): number;
}
export interface Clock { nowMs(): number; }
export interface SaveRepository {
  list(): Promise<readonly SaveSummary[]>;
  read(slot: SaveSlot): Promise<SaveReadResult>;
  write(slot: SaveSlot, payload: SaveEnvelope): Promise<SaveWriteResult>;
  remove(slot: SaveSlot): Promise<void>;
}
```

`SaveSummary` etc. are placeholders for implemented types, not copy-paste compilable code. Choose synchronous port for local storage if simpler and needed to match autosave timing, or async with explicit ordered queue and durable completion before next dependent operation. Do not introduce race conditions by making all legacy sync methods async without design.

- `ContentCatalog` immutable read-only data, index by ID, raw JSON kept outside domain state; expose narrow feature queries, not global `Data` mutation. Unknown ID policy tested.
- `GameSession` sole owner of persistent state and session-local transient gameplay state. No global singleton. `getSnapshot()` readonly clone or immutable structural sharing, not mutable backing references. `state` persistence excludes renderer handles, DOM, listeners and closures.
- `GameCommand` discriminated union for actions (start/load, advance/choose, talk/gift/outing/activity/buy/rest/sleep, enter/interact, minigame result, collectible/photo, save). Derive exact payloads from legacy. Typed `CommandResult` includes accepted/rejected reason, snapshot version, ordered domain events/settlement steps. Query methods have no mutation unless legacy query intentionally records knowledge; separate command for sightings.
- Explicit session phases: title/not started, exploration, dialogue, awaiting minigame, settling, ending. Menu/focus UI state separate. Reject duplicate/out-of-phase input without spending time twice. Preserve actual legacy permissive behavior if externally visible and not a safety issue; log differences.
- Inject content, clock, gameplay RNG and optional separate minigame/cosmetic RNG, storage, logger, photo capture port. Do not create `Math.random`/real timers in domain. Seed and persisted RNG state contract; cosmetic randomness must never alter forecast or event rolls.
- Domain events facts (`AffectionChanged`, `SlotAdvanced`, `EventStarted`, etc.) and application effects (save, teleport cue, dialogue open, audio cue). Do not let UI event listener change authoritative state. Event listener exceptions recorded, no silent loss of critical state update. Preserve ordering at public boundary.

## R01.06 — World coordinates and game loop contract

Legacy `location.x/y` are grid coordinates and legacy tileSize=32 pixels. Choose world mapping for Phase B, e.g. X = grid X * metersPerTile, Z = grid Y * metersPerTile, Y vertical. Confirm actual tile origin, center offsets and FP continuous movement before deciding; do not reinterpret legacy save x/y. Define `GridToWorld`, `WorldToGrid`, anchor/spawn mapping, collision convention, orientation (document degrees vs radians). Add round-trip tests incl. negative/out-of-bounds, center/edge. Gameplay grid remains authoritative for now; visual scene is replaceable. Renderer cannot define walkability by mesh presence. Future world/collider extensions require ADR.

Movement simulation can use fixed step (candidate 60 Hz, clamp frame delta, max catch-up steps) but must preserve traversal speed and interaction outcomes; don't force slot clock to run with real time. Separate UI timers/minigame clock, RAF render interpolation, slot advancement by command. Pause/background/tab resume must not create phantom movement or duplicate slot. During Phase A keep legacy loop adapter where needed; test ownership and avoid two RAF loops. Use explicit lifecycle `start/stop/dispose`; release listeners, timers, audio and subscriptions.

## R01.07 — MVI and compatibility bridge

Use `Intent -> Controller/Dispatcher -> Use Case -> Snapshot/Events -> ViewState -> View`. UI state contains current screen, selected menu item, dialogue text/options, HUD, modal, hints, notifications. Do not include per-frame vertices/particles/transforms. Avoid React migration; plain DOM + small typed store sufficient. Preserve existing CSS, view behavior and keyboard/touch handling until Phase B/R10; no redesigned UI now.

Compatibility bridge can expose a narrow TS-like facade to legacy views, mapping reads to snapshot and writes to commands. Audit all direct legacy mutations (including nested property assignments and methods from World, Collect, Living, UI, Screens, MiniGames, Audio). A read-only snapshot facade breaks writes if not adapted; do not return mutable objects to hide that. Migrate each write path, classify `READ`, `COMMAND`, `VISUAL_ONLY`, `DEFERRED`. If temporarily dual runtime for comparison, run shadow simulation with isolated state and no real side effects; one authoritative writer per playable mode. No duplicate saves, inventory increments, event handlers, audio or timers. Bridge tests fail if legacy UI directly mutates new core.

## R01.08 — Foundation tests and gate

- Build minimal actual boot flow, not hello-world scaffold. Legacy playable reference still works; new shell calls real migrated or explicitly legacy-owned session through interface. `createGame()` with injected fake ports works in Node.
- Architecture negative tests pass; strict typecheck; no forbidden imports; dependency graph and module boundaries report.
- Test store event order, snapshot immutability, session isolation, lifecycle cleanup, port failures, command rejection. No real browser dependency in unit tests.
- Documentation `ARCHITECTURE.md`, `MODULE_BOUNDARIES.md`, `COMMAND_CONTRACT.md`, `BUILD_AND_TEST.md`, `WORLD_COORDINATES.md`, `LEGACY_BRIDGE.md`.
- R00 test suite still green or baseline-known failures identical. Build legacy and modern entrypoints; production smoke if browser available. Record any blocker. R01 gate: architecture enforced, playable fallback retained, meaningful core interfaces exercised, no feature loss or silent migration.

# 5. R02 — GAMEPLAY ENGINE MIGRATION (THE CRITICAL PATH)

## 5.0. Migration strategy

Use characterization + differential testing. For every slice: baseline scenario → map old APIs to new → implement pure rules → compare same command sequence and snapshots → connect compatibility view → confirm one authoritative writer → mark migration ledger → checkpoint. Keep old implementation callable only by oracle or separate legacy mode. Do not use new code as its own oracle. Do not change expected outputs without a documented approved difference. R02 is not a renderer rewrite.

`reports/phase-a/r02/migration-ledger.json`: original module/method or behavior, source range/file, new owner, tests, adapter, status, known difference, commit/revision. Include write paths, event ordering and UI callers. Maintain coverage of 7 maps, 5 minigames, all heroines, all event/ending types and actual data opcodes. A feature is migrated only when the authoritative path is new and tested. A feature merely called via old core stays `LEGACY_BRIDGED`.

## R02.01 — Content loader / localization / schema

Implement raw content loader from existing JSON, sort and merge like legacy, validate shape at ingress, detect duplicate keys/IDs and cross refs before indexes. Preserve authored text and translations byte-for-byte where possible, semantic equality mandatory. Use types for map, tile, character, schedule, item, dialogue graph/node/choice, event, ending, activity, shop, minigame, decor, art, villagers, collectibles. Preserve optional fields and unknown extension fields when needed; do not strip condition/effect properties. Do not hardcode IDs beyond actual fixed game semantics.

Separate raw content from indexed runtime data. `_file`, `_k`, generated IDs, map solid arrays and localized registration built deterministically. Verify legacy sort semantics, `heroineIds` ordering, event/ending priority ties. Map row parsing and tile default semantics must match. Locale `en`/`vi` behavior, fallback, token substitution `{player}`, nickname, journal, ending, item and map labels. Existing missing translation warnings preserved; new malformed content blocked.

Tests: per file semantic diff, all references, stable index order, duplicate data rejection, missing vs empty optional value, localized text snapshots, input object not mutated unexpectedly, fixture intentionally invalid. Ensure content validation reports pre-existing issue rather than masking it with a new default.

## R02.02 — Utility, RNG, state and time

Port seeded algorithm bit-for-bit, `int`, `pick`, `weighted`, zero seed behavior, numeric coercion and object key order. Forecast build forced weather and default weights, day indexing; state stores rngState unsigned. Inject clock for default seed and savedAt; explicit seed in tests. Do not use JSON cloning indiscriminately each frame; use copy at snapshot/transaction boundary. State codec mirrors all persisted fields:

`version`, `playerName`, `day`, `slot`, `money`, `stats`, `affection`, `flags`, `inventory`, `journal`, `forecast`, `location`, `seen`, `eventLog`, `talkCount`, `talkedToday`, `giftedToday`, `outingLast`, `friends`, `npcChat`, `collected`, `photos`, `knowledge`, `ending`, `playSlots`, `rngState`.

Nested dynamic keys (`knowledge.pull`, schedule/bio/gifts, rival flags, NPC data, photo metadata) explicitly preserve. Don't lose them through overly strict schema. New game actual money 40 and affection 70 from verified source, not generic default. Time step four slots and new day; reset daily fields at correct point; move rival/pull rules into explicit relationship service invoked in same sequence; maintain `newDay`/`over` and event ordering. Pure time service should not know UI/save. Test hundreds of RNG draws from oracle, seeds 0/1/boundary; forced weather draw count; day 30 → 31; save/load restores next RNG output. Preserve `Date.now` seed masking semantics where applicable.

## R02.03 — Conditions and Effects DSL

Implement parser/evaluator with typed AST and explicit resolver context. No eval. Grammar from source: booleans/null/empty, AND arrays, objects `any`, `all`, `not`; comparisons `== != >= <= > <`, `in`, `!in`, truthy/negated path. Legacy equality uses boolean truthiness/numeric/string coercion, RHS recognized path via pattern; don't broaden syntax silently. Support root vars and paths as enumerated in legacy source. Separate validation vs runtime behavior; preserve legacy permissiveness for existing content but reject invalid new content. Bound input length/depth for imported untrusted data; if safety hardening changes behavior, ledger and tests.

Effects: inspect every actual parse/validate/run opcode (and every occurrence in data), create exhaustive dispatch; condition/effect parse caches scoped to catalog or bounded. Effects that mutate flags, money, stats, items, affection, journal etc. call pure domain rules; deferred slot/goto/ending routed via application pending commands; preserve effect order and warnings. No arbitrary command string execution. Generate test case per opcode with normal/invalid/boundary, compare state and events. Check unknown stat/item/heroine and unknown token behavior. Ensure all data conditions/effects validate or documented legacy exceptions remain.

## R02.04 — Relationship, inventory, stats and journal

Implement affection stage, hearts (half steps), cap [0,100], repeat talk positive gain floor half, tag weights rounding and nonzero minimum, gift level precedence (direct like/dislike before tag rules as actual source), configured gift delta, per-day gift/talk/outing counters. Extract rival rules carefully. Implement money floor, stat cap, inventory add/remove, item validity, journal deduplication and localized metadata. Don't change no-op or warning semantics in existing gameplay. Use commands for user actions, validate availability before consuming resource; compare side effect ordering. Tests C005–C010, exhaustive thresholds and tag/gift item matrix, exact delta/event payloads, repeated action and insufficient inventory/funds. If legacy accepts invalid negative quantities from unreachable API, document and distinguish validated new command boundary from player-visible rules.

## R02.05 — Dialogue state machine

Port `start`, `startInline`, `startNodes`, `_begin`, `advance`, `choose`, `resolveMinigame`, context/tokens/speaker view, `_enter`, `_finishDialogue`, `abort`. Read actual dialogue schemas and node types. Maintain current dialogue ID, node, choice availability, option lock hint, speaker/expression metadata, inline lines, opts (`slotCost`, eventId, kind, etc.), seen count and timing of effects. Distinguish transient dialogue state from persisted state. Dialogue view mapper emits plain text/IDs/expression cues; no Three.js or DOM. Test graph branches, locked choices, node entry effects exactly once, end/abort, missing node fallback/warning, minigame wait/resume, localization and nickname/tokens. Ensure repeated input cannot apply one effect twice; preserve legacy player-visible order.

## R02.06 — Event engine, schedules and endings

Events: preserve record/ready/roll/canRun/available/first/markRun/complete. Use FNV-style event/day/slot hash exactly as source, chance comparison, random daily guard, once/repeat cooldown, presence rules except forced, priority and stable tie ordering. Mark at start, journal on completion. Test all trigger types, repeat same day/next day, ties, forced/random interactions, abort/reload behavior. Do not accidentally roll new random value each render.

Schedules: `resolvePlace` rule order then default slot; resolve `map/anchor`; collisions among heroines using legacy neighbor order, valid solid=false tiles; stable heroine iteration; record sightings on arrival/refresh at correct time. Keep knowledge schedule history and weather. Test all slots for each heroine, specific conditions (rain/flags/events), invalid anchor baseline warnings and collisions.

Endings: preserve DataStore sorting, first match and last fallback, explicit/finale ending resolution, localized epilogue tokens. Test each defined ending's predicate with fixtures, including precedence when multiple match. If an ending appears unreachable by actual player route, mark reachability finding; don't change story to force route.

## R02.07 — Application Flow and settlement (largest risk)

Replace `Flow` with feature use cases plus a settlement coordinator. Preserve authoritative `pending {slots,goto,ending}`, `lastSettle`, current NPC loc, `_onEnd` order and all public API behaviors used by views. Commands validate state/condition before applying. Settlement must be ordered, not parallel `Promise.all` side effects.

Required trace fields: action, accepted/rejected, pre/post state hash, ordered events, ordered settlement steps, RNG state, save attempt/outcome. Legacy settlement sequence specifically: event complete → cost capture/reset pending → teleport if pending → ending/finale OR advance → on each slot, day over check/ending, refreshNPCs, slot step, new day autosave, forced check and stop. Verify exact details from code, not only this description. `beginForced` teleport then start event; `dueForced` on load. If interrupted cost drops in legacy, don't silently make it resume; record separate design issue. Do not recursively settle without guard; use explicit loop/continuation with bounded steps and report loops. Ensure forced event does not fire twice across autosave/load; compare oracle instead of inventing an idempotency rule.

Use cases: start game incl intro/journal through presentation-facing application contract; talk/meet/idle/special menu; gift; outing; buy; activity; rest/sleep; villager conversation/friendship/favor/gossip; map enter/hotspot interaction; choose/advance/abort; minigame resume; slot advance; end game; save/load. Preserve availability, slot cost, money, affection, event flags and UI cues. Keep errors typed and actionable. Save failure handling characterized; do not silently mark save success if storage fails. Avoid transactional changes that alter externally observed order unless approved.

## R02.08 — World, movement, focus and interaction

Create pure map catalog queries and world simulation boundary. Map rows, derived solid tiles, spawn/anchors/transitions/hotspots; preserve walkability and focus order (inspect `World.findFocus`, `FirstPerson._focus`, `World.interact`, `Living`). Separate gameplay tile movement/continuous FP collision from presentation camera. Keep legacy movement adapter until replaced by tested pure rules; expose semantic input command and resulting grid location. Test walking bounds/walls, invalid transition, occupancy, freeze/dialogue, reach/facing, keyboard repeat, location sync, teleport exact spawn, NPC interaction, hotspot condition and time gate, all bidirectional transitions. Use pure coordinates; don't let 3D meshes decide game state. `World.draw`, R25, R3D, Models, Art, Anime stay presentation legacy. Distinguish `Living` ambient wandering/cosmetic bark from gameplay-relevant entities/friendship. Retain visual animation semantics through view adapter where feasible.

## R02.09 — Collectibles, photography and minigames

**Collectibles:** read `Collect` and `collectibles.json`; port visibility rules, pickup, duplicate prevention, set progress, UI names/descs. **Photo:** separate eligibility/subject/caption/metadata/album/remove from actual canvas screenshot port; preserve saved photo shape and size policies of legacy. Do not promise a new photo renderer. Capture failure must not create false success. Test state and metadata round-trip and bridge screenshot path.

**Minigames:** for each of race, quiz, piano, fishing, cooking, derive explicit state machine, inputs, timing, random source and result payload from original. Pure scoring/rules separated from DOM and timers. Use controlled clock/RNG for tests; preserve distribution and input semantics (legacy randomized sort in quiz is not uniform; don't silently replace with Fisher-Yates during parity migration). Legacy UI may remain as presentation adapter, but result mapping and authoritative game mutations must use new application. Ensure timer cleanup on cancel/exit/load, double callback guard, no reward twice, no leaked input listener. Cover win/loss/tie where supported, boundary times, abort, reconnect to dialogue. Do not claim minigame migration complete merely because a mock result returns from a test. Browser actual interactions required when environment supports; mark blocked otherwise.

## R02.10 — Save compatibility, migration and data safety

Version 1 envelope shape from source; preserve `meta.version`, `state.version`, `savedAt`, `name`, `day`, `slot`, localized `place`, `hearts`, `flowLocation` (null baseline). `GameState.serialize` only defaults keys plus values; dynamic nested keys survive. `deserialize` fills missing defaults, merges nested stats/affection/knowledge/location, rebuilds forecast if missing, restores RNG, clamps slot/day as legacy. `afterLoad` resets pending/active dialogue and refreshes NPCs; main loads forced event if due. Distinguish serialized state from normalized loaded state in tests.

Design: new versioned namespace e.g. `threeSeasons.renaissance.save.` with codec accepting V1 and writing V2 only if justified by schema change. Do not bump for cosmetic refactor without reason. Keep V1 raw data untouched. Validate into temporary state; apply only if accepted; on failure keep live session and prior save. Atomic write at single key when possible; stage/backup strategy if multiple keys; handle quota/denied storage/malformed JSON/version unknown. Preserve four slots/manual/auto, overwrite/remove only user-intended target. Import/export JSON with size/depth bounds and schema checks, no eval. File origin vs localhost storage are distinct; provide migration bridge via explicit export/import or same-origin copy with user control, not promise auto access across origins. No accessing user saves during development; synthetic fixtures only. Avoid importing hostile prototype keys; safe object handling. Unknown extra fields: define preserved extension bag or explicit behavior from legacy; don't silently drop nested fields necessary for gameplay. No remote upload.

Tests: all V1 fixtures, current codec round-trip, loaded next RNG output, missing forecast, partial nested objects, invalid slot, corrupt payload, future version, storage write failure, quota, autosave ordering, no mutation on rejected load, legacy keys unchanged, EN/VI metadata. Simulate storage isolation, list/remove, import/export and large photo payload. Repeated save/load does not duplicate event/reward. Any deliberate validation hardening documented with reason and behavior diff; no claim of accepting every malformed legacy payload.

## R02.11 — Legacy UI integration / MVI bridge

Map each actual UI action to command and view state. Preserve title/new game/load flow, HUD date/time/weather/money/stats, exploration focus, dialogue choices/locked hints, phone/relationship knowledge, inventory/shop, settings locale/audio/gfx/view, minigame views, collectible/photo album, endings. Use one game session writer; remove direct writes in bridge for migrated slices. Audio cues derived from events/legacy presentation (no new soundtrack). Bind input subscriptions once; lifecycle stop/dispose. Keep old graphics visually unchanged, except necessary technical fixes documented. Expose test harness only in dev/test build, no global debug object production. Test repeated start/title/load, no duplicated listeners/RAF, modal input blocking, ESC/back semantics, locale switch, save slot UX and error state.

## R02.12 — Differential regression engine

Implement shared scenario format, e.g. `{id,seed,clock,contentRevision,initialFixture?,commands:[...],expectedTrace...}`. Legacy adapter and new adapter run same sequence in isolated sessions. Normalize only known nondeterministic presentation fields (wall-clock timestamps when not injected, render-only pixels, ephemeral object identity); explicitly list normalizers. Do not normalize away affection, flags, item counts, day/slot, RNG, NPC location, event ordering or settlement cost. Deep diff reports JSON path, first failing command, legacy/new values, seed, fixture, warning diff. Preserve order of event arrays; sort only map/object keys if semantics unaffected.

Testing layers:
- Unit pure rule boundaries and negative inputs.
- Differential case matrix C001–C037 and every reachable opcode/ending/event family.
- Scenario long playthroughs (at least 10 deterministic seeds, distinct scripted approaches: heroine-focused, mixed, minimal/idle, activity/economy, forced events, save/load); not claim exhaustive story coverage. 30-day loops bounded; assert terminal condition and no hang. Use actual actions; synthetic fixture tests separately.
- Property tests without new dependency if feasible: affection within cap, money nonnegative, no impossible slot, deterministic seeded forecast, same save/load continuation, stable transition mapping, duplicate pickup/reward prevention where legacy contract requires.
- Browser smoke and integration: actual commands through UI; route maps, dialogue/minigames, save/load, title, locale. Capture errors and screenshots; baseline comparisons limited to same browser/backend/resolution/seed. No GPU benchmark claims.
- Coverage target: critical rule modules >=90% statements and >=85% branches as starting gate, plus behavior coverage matrix; overall line percentage is not substitute. Exclude generated/legacy/vendor from new coverage only with documented config; no exclude critical modules because tests fail. If threshold infeasible due baseline limitations, report gaps explicitly, do not lower silently.

### R02 exit gate — gameplay parity

1. All original features accounted for; migrated authoritative core for normal playable path; any retained presentation adapters listed, core migration exceptions explicitly marked and prevent full signoff if essential.
2. Headless engine runs in Node without DOM/Three.js; two sessions isolated. 30-day scenarios terminate correctly and save/load continuation verified.
3. New implementation matches legacy characterization for applicable scenarios, including actual aff=70/rival logic, random event hash, forced/autosave/teleport order, all five minigame result contracts, localization and save. Zero unexplained divergences; no new critical warning.
4. Actual legacy and migrated browser smoke pass if available; blocked tasks not called pass. Existing art/renderer remains playable while Phase B pending.
5. V1 compatibility, no destructive writes, no direct UI core mutation; architecture/typecheck/test/build gates pass. Legacy reference still retained.
6. `docs/GAMEPLAY_ENGINE.md`, `docs/SAVE_MIGRATION.md`, `docs/LEGACY_BRIDGE.md`, migration ledger and parity report include evidence, differences and next actions.

# 6. R03 — CLI ASSET R&D & PRODUCTION PIPELINE

**Goal:** prepare proven, legally usable, coherent GLB assets and a reproducible asset pipeline. Not redesign every map. This can run partly in parallel with R01/R02 in separate paths after R00 content inventory, but R03 full handoff depends on stable interfaces and test harness. Use real browser-rendered previews; no Blender/VRoid GUI.

## R03.01 — Art Bible and reference research

Write `docs/art/ART_BIBLE.md`, `STYLE_GUIDE.md`, `REFERENCE_REGISTER.md`, `MATERIAL_PROFILES.md`, `ASSET_REQUIREMENTS.md`. Visual target: Japanese seaside town, nostalgic summer, stylized anime 3D, inviting rather than photorealistic. Reference products: Natsu-Mon! (town exploration & seasonal atmosphere), Boku no Natsuyasumi (nostalgia and environmental detail), Persona 4 Golden (recognizable compact town/human-scale places), Shin chan: Shiro and the Coal Town (composition and warmth), Nuclear Harbor (asset processing/render/QA engineering only). Do not reproduce proprietary models, textures or character designs; reference for principles. Use links/notes and only store images where permitted. Do not imply any product is a visual result of our game.

Art rules:
- coherent silhouette, simplified but designed architecture, human-scale Japanese storefronts, roofs/eaves, utility poles, signs, curtains, vending machines, seaside details; no generic medieval fantasy pack as default.
- moderate stylization; avoid sharp neon, glossy plastic everywhere, extreme outlines, mismatched proportions. Warm off-white plaster, muted blue/green accents, weathered wood, deep green vegetation, turquoise coastal water, blue sky, evening warm coral/amber. Palette hex values can be proposed with swatches; don't hard-lock material base color before preview.
- consistent material treatment: environment PBR or stylized standard with restrained roughness/metallic, correct sRGB base color/emissive and linear normal/roughness/AO; MToon for future character. No arbitrary darkening to fake shadow. Textures selective, not photo-noise; no use of emissive to fix underlighting.
- readable foreground/midground/background, landmarks, natural prop placement; density without clutter. Camera intent third-person primary proposal, first-person retained; current gameplay grid remains stable. Test asset near and far, not only isolated glamour shots.
- Time presets morning/afternoon/evening/night are Phase B; R03 preview uses consistent neutral/stylized test light and optionally two fixed moods to reveal palette compatibility. No production ocean/weather yet.

Art reference rubric: style fit 30, material/color cohesion 20, silhouette/scale 20, technical quality 15, reuse/modularity 15; license is separate mandatory gate, not weighted. Candidate score with notes; only visual reviewer can rate art fit from actual previews. Agent that cannot see images must mark aesthetic `NEEDS_REVIEW`.

## R03.02 — Asset scout and shortlist

Find 20–40 relevant candidates as a planning target, not a quota; choose ~12–25 high-value production-candidate models if quality/legal/storage permit. Prefer coherent family and free direct-download GLB/glTF. Focus Home and Town Square/Beach vertical slice coverage.

| Category | Priority examples |
|---|---|
| Interior | bed, desk, chair, shelves, wardrobe, lamp, plant, window/curtain, books |
| Town architecture | 2–4 modular houses/storefronts, roof/wall variations, door, windows |
| Street | utility pole, wire (procedural allowed), vending machine, bench, bicycle, street lamp, sign, fence |
| Nature | 2–3 tree silhouettes, bushes/grass/flowers/rocks |
| Coastal | beach parasol/bench, pier components, coastal barrier, stall, rocks; terrain/water later procedural |
| Materials | wood, plaster, roof, pavement, sand, grass; small tiling textures |
| Character test | one legally suitable rigged GLB/VRM test model if readily available; NOT official heroine |

Research candidates: Kenney furniture kit (https://kenney.nl/assets/furniture-kit), Quaternius stylized nature (https://quaternius.com/), Poly Pizza (https://poly.pizza/), Poly Haven (https://polyhaven.com/), ambientCG (https://ambientcg.com/), Sketchfab (https://sketchfab.com/), Japanese Town Pack 150 (https://ugokiya3.itch.io/japanese-town-pack-150), DPC Labs Japan Backstreet (https://dpclabs.itch.io/japan-backstreet), HanX Japan Town Pack (https://hanx-games.itch.io/low-poly-japan-town-pack). These are research leads, not authorization or guaranteed free/downloadable GLB. Verify current URLs, individual licenses and formats; paid/login/nonredistributable leads excluded from acquisition. Record alternatives for gaps. Do not scrape bypassed downloads.

## R03.03 — Licensing and provenance gate

Each asset ID has original page, download URL (if public), author, exact license name/version and license URL/text evidence, acquisition date, original archive/file SHA-256, modifications, attribution text, source distribution restrictions, game/browser distribution status and reviewer decision. CC0/CC-BY often suitable when actual license verified; custom licenses require explicit permission for embedding/distributing asset to browser clients. Public website can expose raw GLB bytes; do not assume game-use permission allows unrestricted downloadable asset or standalone redistribution. If uncertain, mark `license-review` and do not put in public production folder. Do not upload paid source files to public repo. Retain required credits and modification notice. Dependencies/vendor license inventory separate. If AI-generated asset considered, require authorized service/use rights/provenance; no paid tool or key now. Legal audit is practical screening, not legal opinion.

Statuses: `candidate`, `rejected-license`, `rejected-style`, `downloaded-quarantine`, `validated`, `processed`, `previewed`, `approved-for-prototype`, `approved-for-production`, `needs-human-review`. License gate before publishing; `approved-for-prototype` does not automatically grant production distribution. Maintain `art/manifests/candidates.json`, `assets.json`, `licenses.json`, `docs/CREDITS.md` generated from approved entries. Tests reject missing provenance, inconsistent hashes and production entry without redistribution decision. Negative fixture: valid GLB with unknown license must not be promoted.

## R03.04 — CLI architecture and commands

Asset pipeline modular Node scripts, pinned glTF Transform CLI/API, optional Sharp for image processing if available. No Blender dependencies. Commands (implement and document exact flags; these are target interfaces):

```sh
npm run assets:catalogue
npm run assets:fetch -- --id town.house.001
npm run assets:inspect -- --id town.house.001
npm run assets:validate -- --id town.house.001
npm run assets:normalize -- --id town.house.001
npm run assets:optimize -- --id town.house.001 --profile architecture
npm run assets:preview -- --id town.house.001
npm run assets:preview -- --category architecture
npm run assets:report
npm run assets:verify
```

- Fetch explicit approved URLs only, no arbitrary shell interpolation, verify protocol HTTPS, limits, checksums, content type and actual magic bytes; retries bounded, cache idempotent, no credentials. Avoid untrusted archives/path traversal, zip bombs, symlinks, oversized textures, nested archives; unpack into quarantine using safe paths. No executing embedded scripts or installers. No network in default build/test; separate `assets:fetch` task, no mass download.
- Original bytes preserved or hash/source documented; output derived immutable by manifest+processing profile. Process to temp and atomically promote on successful validation. Cache key includes input hash/tool version/config hash. No silent overwrite of production variant. Re-run same pipeline yields stable manifest and expected semantic output; binary deterministic only when tool guarantees, report variability.
- Use `gltf-transform inspect` and `validate` where supported by pinned CLI; verify `--help`, installed versions and exit codes. For extra validation use Khronos glTF Validator or compatible library if necessary. Sample commands (verify syntax, don't assume all flags available):

```sh
npx gltf-transform inspect input.glb
npx gltf-transform validate input.glb
npx gltf-transform optimize input.glb output.glb --compress meshopt --texture-compress webp
```

Do not run the optimize preset blindly; inspect its default transforms. Prefer explicit dedup/prune/texture compression/meshopt passes based on asset profile, avoid simplification unless justified by measured quality and preview. Meshopt reduces transfer size, not necessarily draw calls or FPS. KTX2/Basis optional later only if encoder available and loader supported; no heavy install. WebP support and required extension verified by runtime loader. Decoder served locally. Source GLB and optimized variant both validated and compared.

## R03.05 — Asset manifest contract

Example, not actual source/license/measurements:

```json
{
  "schemaVersion": 1,
  "id": "town.house.001",
  "category": "architecture",
  "status": "needs-human-review",
  "source": {
    "pageUrl": "VERIFIED_SOURCE_PAGE",
    "downloadUrl": "VERIFIED_DOWNLOAD_URL",
    "author": "VERIFIED_AUTHOR",
    "licenseId": "VERIFIED_LICENSE",
    "licenseUrl": "VERIFIED_LICENSE_URL",
    "acquiredAt": "ACTUAL_TIMESTAMP",
    "sha256": "ACTUAL_SOURCE_HASH",
    "attribution": "ACTUAL_REQUIRED_CREDIT",
    "browserDistribution": "review-required"
  },
  "processing": {
    "profile": "architecture",
    "toolchain": {},
    "configHash": "ACTUAL_CONFIG_HASH",
    "changes": []
  },
  "runtime": {
    "path": "assets/models/town/house-001.glb",
    "sha256": "ACTUAL_OUTPUT_HASH",
    "units": "meters",
    "scale": [1, 1, 1],
    "rotationDegrees": [0, 0, 0],
    "pivot": "ground-center",
    "castShadow": true,
    "receiveShadow": true,
    "requiredExtensions": []
  },
  "metrics": {
    "triangles": null,
    "materials": null,
    "textures": null,
    "bytes": null,
    "bounds": null
  },
  "collision": {"type": "box", "reviewRequired": true},
  "style": {"collection": "nostalgic-summer", "materialProfile": "architecture"},
  "preview": {"status": "not-run", "files": []}
}
```

Actual manifest must validate schema, unique IDs, safe relative paths, numeric finite transforms, existing files/hashes, licensing status, runtime extension support. Keep source transform metadata (axis/up/original units) and runtime correction. No hardcoded URLs in gameplay; presentation asset registry resolves `assetId -> AssetDescriptor`. Unknown asset explicit error or dev-only placeholder, never invisible production failure. Source files not served by Vite public directory. Registry sorted deterministically and generated credits reproducible.

## R03.06 — Normalize geometry, transform and material

GLTF coordinate convention +Y up, meters convention; verify actual asset units and front axis, target ground-center pivot for static props; preserve doors/animation anchor pivots where needed. Measure bounding boxes from transformed geometry, not guessed. Normalize via wrapper root or manifest correction, avoid baking transforms that break skinning, morph targets or animation. Record reference dimensions (e.g. door ~2 m and bench scale), verify grid/world mapping with ruler/debug mannequin. No normalize all objects to unit cube; world scale meaningful.

- Static geometry: validate finite vertices/normals/UV, material groups, indices, bounding boxes, negative scale/mirrored winding, non-manifold warnings if relevant, duplicate nodes, unused texture. Do not repair source destructively.
- Texture: baseColor/emissive sRGB and data maps linear, alpha modes OPAQUE/MASK/BLEND; avoid converting alpha away or double gamma. Correct UV orientation/importer settings; texture resize preserving aspect, mipmap, repeat. Keep normal maps meaningful; test roughness/metallic channels and opacity.
- Architecture profile: restrained PBR, no excessive glossy metallic walls; exterior appropriate shadow flags; interior props reuse palette. Material profile parameters may be applied by runtime adapter, preserving original variant. Use tint overrides with measured examples, not global random recolor.
- Nature: retain cutout transparency, double-sided where needed, avoid overdraw; mark instancing candidate, no full vegetation shader now.
- Character: separate quarantine/profile. Validate skeleton, inverse bind matrices, animation clips, morph targets, VRM extension, humanoid rig, expression and license. Don't use generic geometry flatten/prune/simplify transforms if extension data could be lost. Keep unmodified source if safe, retargeting deferred R08. No official heroine redesign without approval.
- Collision metadata: simple AABB/box hints, footprint, ground anchor, optional multiple volumes; not automatic gameplay collider from mesh in Phase A. Validate against bounds and annotate review; visual metadata separate from gameplay map. No physics engine dependency.

Proposed initial per-asset review budgets (not absolute requirements): small props ~1k–5k triangles, typical buildings ~5k–25k, foliage ~1k–10k, textures 512–1024 for small props and up to 2048 for significant architecture. Evaluate draw calls/material count and visual importance; exception with metrics and justification. No target hardware confirmed; not performance claims. Record bytes before/after, triangles, primitive/material/texture counts, texture resolution, bounds, extension, animations, GPU memory estimate (label estimate). Don't optimize blindly to meet triangle budget.

## R03.07 — Modern Three.js preview harness

Standalone Vite page `asset-preview` or equivalent, modern pinned Three.js, `GLTFLoader`, local Meshopt/Draco/KTX2 loader only for extensions actually used. Three.js legacy r128 must not load these assets as proof of compatibility; Phase B uses modern engine. Keep preview isolated from gameplay. Browser load through localhost, no CDN, no raw external requests. Configure renderer color space, tone mapping/exposure, fixed lighting, floor/reference grid, camera framing based on bounds. Avoid artistic lighting hiding defects; neutral studio preset + optional summer test preset. Render actual GLB, await load/texture decode/shader compilation and at least stable frame; expose ready/error state for Playwright. No arbitrary sleep-only success. Capture console/page errors/request failures and extension warnings.

CLI preview target:

```sh
npm run assets:preview -- --id town.house.001 --width 960 --height 720
npm run assets:preview -- --id town.house.001 --variant source
npm run assets:preview -- --id town.house.001 --variant optimized
npm run assets:preview -- --category architecture --contact-sheet
```

Angles: front, side, back, 3/4, top where useful; reference meter ruler, close-up texture/alpha; rigged character bind pose + animation frame if supported. Fixed seed/time/camera parameters. Source vs optimized side-by-side at same framing/light. Record camera, renderer/browser backend, revision, asset hash, resolution, actual GPU/software mode. Generate contact sheets via Sharp/Node image tools or HTML screenshot; actual previews only. Check blank/transparent frame, clipping, missing texture/pink shader, NaN bounds, loading fail, broken orientation, floating/buried model, scale mismatch, alpha sorting, material roughness, animation damage. Image-diff threshold calibrated using repeated same-source screenshot on same environment; do not use pixel threshold as aesthetic score or compare GPU/browser across hosts. If agent cannot visually inspect images, mechanical checks and `NEEDS_REVIEW`; send evidence for user. If WebGL blocked, process files structurally but no fake visual PASS.

Resource handling: cache shared GLB read-only definitions; clone instance safely (skin clone helper if needed); dispose geometry/material/texture only when no references; cleanup renderer on teardown. Test load/release multiple assets; no leaked canvas/RAF/listeners. Preview sandbox not R04 implementation.

## R03.08 — Tiny coherence scenes (NOT full vertical slice)

Create two small declarative scene fixtures in `art/scene-definitions/`: `interior-material-study` (bed/desk/chair/books/plant/window prop), `town-street-material-study` (2–3 buildings, street prop, tree, bench, simple ground). Optional coastal prop lineup. Use approved candidate assets and known world-unit transforms. Blockout ground plane/ruler allowed. No NPC story, ocean shader, new gameplay, or final level design. Purpose: inspect scale, palette, material and composition consistency of imported assets under fixed light, catch mismatched packs. Capture wide + close detail, two moods (neutral/afternoon-like). Scene schema version, asset IDs, instance IDs, positions/rotation/scale, camera, environment preset. Validate references and finite transforms. This fixture defines Scene Builder handoff, not finalized map coordinates.

Example schema:

```json
{
  "schemaVersion": 1,
  "id": "town-street-material-study",
  "units": "meters",
  "instances": [{"id":"building_01","assetId":"town.house.001","position":[0,0,0],"rotationYDegrees":0}],
  "cameraPreset": "study-three-quarter",
  "lightingPreset": "neutral-studio"
}
```

Future Phase B map linkage uses gameplay IDs/spawns/anchors and documented grid transform. Do not overwrite `maps/*.json` to fit preview. Keep required asset coverage/gaps for each real map, including Home, Square, Beach, Library, Hotel, Arcade, Rooftop. Identify reusable families and missing specialty props; no need to acquire all assets now.

## R03.09 — Asset tests and reports

| Test | Required evidence |
|---|---|
| Manifest schema/IDs/path | valid fixture and malformed/duplicate/traversal rejection |
| License gate | missing/restricted/unknown license not promoted |
| Download/cache | fake local fixture, hash mismatch, retry bound, no real network in tests |
| Archive safety | malicious relative path/oversize fixture rejected |
| Inspect/validate | known valid GLB and corrupt/truncated/unsupported extension fixture |
| Normalize | finite bounds, unit scale, ground pivot, preserved node transform |
| Optimize | source/output hash/metrics, no broken textures/rig/animation; loader smoke |
| Runtime load | actual GLB renders, extension decoder local, no error |
| Preview | actual image files + metadata, repeated frame stability |
| Scene schema | valid asset refs, missing asset error, transform validation |
| Resource lifecycle | repeated load/release, cleanup; measured counters not GPU memory claim |
| Distribution | no raw quarantine or unapproved models served; credits generated |

Reports: `reports/phase-a/r03/asset-catalogue.md`, `asset-metrics.json`, `license-audit.md`, `rejected-assets.md`, `processing-log.jsonl`, `previews/{assetId}/...`, `contact-sheets/`, `coherence-scenes/`, `phase-b-asset-gaps.md`. Record tool versions, input/output hash, source and license status, before/after bytes and counts, renderer backend, tests and known gaps. No fake screenshot mockup as proof.

### R03 exit gate

- Reproducible CLI asset processing and registry, no GUI requirement; source acquisition documented and bounded.
- Real candidate assets cover at least essential Home and town street material study needs, or specific gaps reported; style and license reviewed separately. No unapproved asset shipped.
- GLB files pass structural validation; approved variants load in actual modern Three.js preview (or explicit blocked runtime acceptance); source vs optimized quality evidence.
- Contact sheet and coherence scene screenshots available when WebGL supports it. Aesthetic signoff pending if human/vision reviewer unavailable. Do not claim final art quality.
- Phase B can consume stable asset IDs, descriptors, material profiles and coordinate conventions. No new mandatory dependency on Blender, VRoid, paid API or network at runtime.

# 7. PHASE A TEST MATRIX & RELEASE-LIKE GATES

## 7.1. Mandatory verification command contract

Implement a single command `npm run verify:phase-a` that orchestrates available deterministic gates and emits machine-readable summary; do not hide skipped tests. Suggested order:

```text
1. content:validate + source/data integrity
2. typecheck (domain/application separate + whole project)
3. lint + architecture rules (including negative tests)
4. test:legacy (characterization)
5. test:unit + integration + parity
6. test:save-compat
7. test:assets (offline fixture)
8. build
9. test:e2e (browser required)
10. assets:verify + preview qualification (WebGL required)
11. generate gate report
```

If browser/GPU unavailable, distinguish `verify:core` PASS from `verify:phase-a` incomplete; exit status/report communicates BLOCKED rather than falsely green. Allow separate core-only command for CI. Artifact paths and exact commands in reports. Test failures nonzero, no `|| true` masking except informational environment probes. Tests use temp dirs and isolated storage; no user's real save. Browser tests run against served production build as well as dev where needed; no external network. Test count and coverage report actual values only.

## 7.2. Definition of Done

| Gate | PASS condition |
|---|---|
| G-A0 Source preservation | immutable baseline/hash + recovery proof, no lost content |
| G-A1 Architecture | rules enforce forbidden dependencies, no hidden global writer, strict build |
| G-A2 Content | data equivalence to chosen baseline, all references validated, no unexplained new warning |
| G-A3 Gameplay | differential cases + long-run fixtures, zero unexplained divergence |
| G-A4 Save | V1 fixtures load, next RNG/event behavior, safe import/export, no destructive write |
| G-A5 UI/runtime | actual playable compatibility path, lifecycle and input tests; blocked if not run |
| G-A6 Asset provenance | every promoted asset legal/provenance evidence, no secret/account/payment |
| G-A7 Asset runtime | validated GLB + actual preview and decoder compatibility |
| G-A8 Art coherence | contact sheets/studies and review notes; pending visual approval distinguished |
| G-A9 Build | documented clean setup/build, local static serve, no runtime CDN |
| G-A10 Handoff | reports, ADRs, migration ledger, known blockers, Phase B contracts |

Only claim FULL PHASE A PASS if all mandatory gates actually pass, including visual review if owner requires it. Otherwise report `CORE_READY / ASSET_PIPELINE_READY / VISUAL_REVIEW_PENDING / BLOCKED` with per-gate results. No numeric progress invented from number of commits. No benchmark performance promise before hardware test. Source baseline counts revision-specific.

## 7.3. Regression policy

- Never modify test expected values based solely on new implementation output. A golden update requires legacy evidence, reviewed change note, reason, and new fixture.
- No mass `skip`, `todo`, reduced assertion, broad try/catch swallowing error, or suppress console warnings to pass gate. Known legacy warnings mapped by exact signature; unexpected warnings fail relevant case.
- Record branch coverage and scenario coverage independently; passing tests don't guarantee correctness of unreachable routes. Keep cases that reproduce fixed bugs.
- Human art review cannot be substituted by a successful JSON parse or aesthetic self-score. Do not claim file/URL is accessible until verified.

# 8. EXECUTION ORDER, PARALLELISM, STOP CONDITIONS

```text
A-ENV/GIT
  -> R00.01-03 (source/content)
  -> R00.04-06 (oracle/tests/fixtures)
  -> R01.01-08 (foundation)
  -> R02.01-04 (content, state, rules, relationship)
  -> R02.05-07 (dialogue, events, flow)
  -> R02.08-10 (world, collections, minigames, saves)
  -> R02.11-12 (bridge, parity)
  -> R02 gate
  -> R03 final preview and qualification
  -> Phase A handoff
```

R03 art research/catalogue/license can run after content inventory in parallel with core migration. Asset tooling can run after toolchain foundation in separate branch/paths. Don't modify lockfile simultaneously without coordination. R03 preview uses modern Three.js only and can be built independently; integrate registry interfaces after R01. Do not start all tasks concurrently. If no GUI/GPU, continue core; if no network, use existing lawful assets and local GLB fixtures for pipeline tests but production acquisition gate remains blocked. If no suitable Japanese architecture assets under constraints, report actual gaps and alternatives; do not spend money or use pirated models. If original source and HTML conflict materially, stop destructive migration, preserve both, select working baseline only with evidence/explicit review.

Priorities: P0 preservation, correctness, save, architecture, content integrity; P1 playable adapter and actual assets, CLI QA; P2 optimization/extra tooling. No milestone scope creep: not implementing final renderer, weather, full map production, bespoke heroine models or new gameplay in Phase A. If resource constraints emerge, reduce candidate count and optional tooling, not quality gates or provenance.

# 9. REPORTING FORMAT (EVERY CHECKPOINT)

Create `reports/phase-a/status.md` and `status.json`. Update existing status, don't create dozens of redundant reports. A checkpoint report:

```text
Milestone / task ID:
Baseline revision / current revision:
Status: PASS | FAIL | BLOCKED | NEEDS_REVIEW | ...
What changed (files and why):
Behavior preserved / deliberate differences:
Commands executed (exact command + exit code):
Tests passed / failed / skipped / blocked (actual counts):
Evidence paths (logs, diff, screenshots, asset manifest):
Architecture violations / warning differences:
Storage / download totals (if relevant):
Known issues and risk severity:
Next dependency and rollback checkpoint:
```

A final Phase A report must state what works now, what still runs legacy, which feature paths are authoritative new, which tests were not run and why, asset distribution eligibility, actual preview backend, performance measurements (if any, clearly scoped), environment limitations and user decisions needed. Include concise reproduction steps from clean checkout, demo URL local only, `npm` scripts, screenshots/contact sheets and exact paths. Archive logs compactly; no raw secret/token/user data. Do not send giant unfiltered logs as report. Include links/paths only for actual files.

# 10. PHASE B HANDOFF CONTRACT

Phase B will build R04 renderer and R05 shaders, R06 Home/R07 Town & Beach vertical slices on these contracts. Required handoff:

- `GameSession` / command dispatcher and read-only snapshot, stable game state schema, ordered settlement events.
- `ContentCatalog` with map IDs, anchors, spawn points, transitions, hotspots, NPC schedules and localization.
- `GridToWorld` mapping and collision contract; renderer must use visual adapter not mutate state.
- `CharacterVisualAdapter` concept (legacy billboard / GLB / VRM); no hard dependency on VRM in core.
- `AssetRegistry`, `AssetDescriptor`, versioned manifest, approved GLBs/textures, material profiles, preview loader and decoder setup.
- `SceneDefinition` schema sample, tiny studies, asset gap list for real maps, Art Bible and review notes.
- Legacy screenshots/feature baseline; parity tests remain gate for every later graphics task.
- Documentation of renderer constraints: native resolution target, separate WebGL canvas, modern Three.js only, no old Canvas 2D downsample; no production implementation yet.
- Runtime no CDN; static build and package policy; offline strategy considered in R11, no false claims now.

If Phase A does not have an aesthetic signoff, R04/R05 technical R&D may proceed on approved lawful test assets, but mass environment production must wait for vertical slice art approval. Do not treat preview of a single house as proof that whole town is beautiful.

# 11. REQUIRED READING (AGENT RESEARCH CHECKLIST)

Research only relevant sections; pin/record versions and date accessed. Do not copy proprietary code/assets. Nuclear Harbor is a reference architecture, not dependency or replacement game. Its license for code does not automatically cover assets.

- Three Seasons original source and data: primary authority for gameplay.
- Nuclear Harbor renderer: https://github.com/nhhthong/nuclear-harbor/blob/main/src/core/Renderer.ts
- Nuclear Harbor asset pipeline: https://github.com/nhhthong/nuclear-harbor/tree/main/tools/asset-pipeline
- Nuclear Harbor screenshot script: https://github.com/nhhthong/nuclear-harbor/blob/main/scripts/screenshots.mjs
- Nuclear Harbor credits: https://github.com/nhhthong/nuclear-harbor/blob/main/CREDITS.md
- TypeScript TSConfig: https://www.typescriptlang.org/tsconfig/
- Vite guide: https://vite.dev/guide/
- Vitest guide: https://vitest.dev/guide/
- dependency-cruiser rules: https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md
- glTF Transform CLI: https://gltf-transform.dev/cli
- glTF specification: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
- Three.js GLTFLoader: https://threejs.org/docs/pages/GLTFLoader.html
- Three.js color management: https://threejs.org/manual/en/color-management.html
- KTX2Loader: https://threejs.org/docs/pages/KTX2Loader.html
- Three.js examples: https://threejs.org/examples/
- Playwright browsers: https://playwright.dev/docs/browsers
- Playwright screenshots: https://playwright.dev/docs/screenshots
- Playwright visual comparisons: https://playwright.dev/docs/test-snapshots
- three-vrm: https://github.com/pixiv/three-vrm (research only if character fixture feasible)
- Creative Commons license descriptions: https://creativecommons.org/share-your-work/cclicenses/ (verify exact asset terms too).

# 12. FINAL AGENT DIRECTIVE

Do the work in small verifiable increments. Start with environment/source audit, not with a new renderer or visual mockup. Do not ask the owner to make routine technical choices already delegated; choose conservative defaults, document them. Stop or request explicit approval only for destructive changes, spending, credentials, unresolved source authority, licensing uncertainty that blocks distribution, or product decisions that change story/gameplay. Continue independent tasks where possible.

The project is successful when the game can be changed visually without rewriting its rules. A neat folder tree and green smoke test are not sufficient. The proof is a deterministic playable engine that preserves the game, safe saves, enforceable dependency boundaries, and real validated assets whose previews can be inspected. Phase A is finished only when the handoff is truthful and reproducible.

**Graphics First, Gameplay Preserved.**

---

## Planning disclosures

This specification was prepared from the supplied HTML, prior Phase A decisions and current reference documentation. It has not run the game on the user's remote host, acquired asset packs, executed migration, or measured GPU performance. Suggested budgets, module names, interfaces, target commands, test thresholds, sample scene/manifest values and milestone ordering are proposed engineering decisions, not existing implementation. The exact remote repo revision, available disk/browser/GPU, asset license and preview eligibility must be verified during execution. The original source and actual oracle traces take precedence over this plan whenever a discrepancy is identified. Document any deviation rather than silently changing source behavior.
