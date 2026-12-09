# Changelog — Three Seasons: One Summer

## [Phase A / R03] - 2026-12-09 (Asset pipeline and preview harness)

### Added
- `assets:*` CLI (catalogue, fetch, inspect, validate, normalize, optimize, preview, report, verify) with schema-checked manifests and license registry, SHA-256 provenance and a 300 MiB download budget.
- `docs/art/` Art Bible, Style Guide, Reference Register, Material Profiles and Asset Requirements; generated `docs/CREDITS.md`.
- Isolated modern Three.js preview entry (0.187.0, local GLTFLoader/MeshoptDecoder) with Playwright Edge capture, 30 screenshots, 6 contact sheets and two coherence scene definitions.
- Offline asset tests (`tests/assets`, 6 files / 53 tests) covering license rejection, path traversal, retry bounds, GLB validation, normalization and credits.
- 22 lawfully sourced prototype assets (20 CC0, 2 CC BY 4.0; 88.4 MiB source, 33.7 MiB runtime).

### Notes
- No Japanese architecture pack was lawfully downloadable; town buildings are declared blockouts.
- Aesthetic review is pending on every asset; nothing is `approved-for-production`.
- The gameplay shell still runs the legacy bridge; R03 adds tooling and evidence, not a renderer.

## [Version 2.0.1-Round3] - 2026-11-04 (Round 3 Regression Verification Resolution)

### Fixed & Enhanced
- **R3-01 (Confrontation Victory Persistence)**:
  - Implemented authoritative `RivalManager.resolveConfrontation(heroine, outcome, day)` and dialogue command `rival <heroine> confrontation_win`.
  - Winning the NTR confrontation drops Kaito influence to <= 15, establishes a 7-day cooldown, clears `rival_<h>` and `near_<h>`, and sets canonical rival phase to `withdrawn`.
  - Ensured victory remains resolved and does not relapse upon daily ticks, save/load, or legacy flag evaluation.
- **R3-02 (Promise Acceptance UI in Phone Calendar)**:
  - Added dedicated "Lời hẹn đang chờ phản hồi" (Offered Promises) section in `PhoneScreen.t_calendar` with interactive `[Nhận lời hẹn]` and `[Từ chối]` action buttons, full deadline/venue details, and conflict warnings.
- **R3-03 (Promise Completion Attendance Token Isolation)**:
  - Isolated promise completion in `Flow._onEnd` and `PromiseManager.complete`: generic casual talk, gifting, or activities no longer trigger premature promise completion.
  - Completion strictly requires explicit attendance tokens or scheduled promise scenes (`kind: 'promise_attendance'`, `eventId`, `attendedPromise`).
- **R3-04 & R3-05 (Missed Promise Scars & Staged 3-Step Reconciliation)**:
  - Defined specific scars (`clinic_abandonment`, `manuscript_neglect`, `arcade_broken_trust`) in `data/memories.json` with multi-step repair workflows and bidirectional alias mapping to canonical categories.
  - Fixed reconciliation dialogue in `data/dialogue/reconciliation.json`: removed invalid `relstate <h> tentative` status; reconciliation properly maintains `reconciling` status across repeat scenes until step 3 completion triggers `reconciled`.
- **R3-06 (Late Promise Offer Prevention)**:
  - Hardened `PromiseManager.offer` and `WorldTick.js` with `offerFromDay`, `offerUntilDay`, and strict `day < dueDay` checks, preventing promises from being offered after their deadlines have elapsed.
- **R3-07 (Narrative Coherence for Romance Betrayal vs Missed Opportunities)**:
  - Gated infidelity scenes (`ntr_mira`, `ntr_yuki`, `ntr_rin`) strictly on active romantic history (`flag.romance_<heroine>`).
  - Authored distinct missed-opportunity scenes (`lost_to_rival_mira`, `lost_to_rival_yuki`, `lost_to_rival_rin`) for uncommitted routes with full Vietnamese localization in `data/strings/vi.json`.
- **R3-08 (Memory Definition Integrity & Cross-File Validation)**:
  - Defined canonical entries for all 6 previously undefined memories (`memory_mira_injury`, `memory_yuki_reading`, `memory_rin_piano`, `memory_summer_festival`, `memory_beach_fireworks`, `memory_shrine_fireworks`) in `data/memories.json`.
  - Extended `tests/validator.js` to semantically enforce that all `memory record <id>` and `scar <h> <id>` calls in dialogues, events, and promises match valid definitions.
- **R3-09 (Promise Journal Titles)**:
  - Standardized `PromiseManager.accept` to use `gs.addJournal({ key, title, text, type: 'promise_accepted' })` with localized titles.
- **R3-10 (Causal Prerequisite Gating for World Rumors)**:
  - Guarded organic rumor spawns in `WorldTick.js` against un-met characters; rumors now require appropriate story origin flags (`met_yuki`, `met_mira`, `rin_arcade_outing`).
- **R3-11 (Repaired Scars Distinction in Hearts UI)**:
  - Updated `PhoneScreen.t_hearts` to separate active fractures from healed historical scars (`[Đã hàn gắn]`).
- **Automated Regression Suite (`tests/defects_regression.test.js`)**:
  - Expanded regression test suite to 18 automated tests covering all Round 3 blockers (R3-01 to R3-11), passing 100% across all 9 test suites.

## [Version 2.0.0-Final] - 2026-11-04 (Gate C, D & E: Overhaul Complete)

### Added
- **Autonomous Kaito Planner & Route Differentiation (Gate C / Phase P4)**:
  - Utility-based daily action planner (`data/rival_actions.json`, `RivalManager.js`) evaluating heroine compatibility, neglect, vulnerability, and action costs.
  - Strict intel and privacy gating: Kaito cannot act on private secrets (e.g., Rin's arcade visits) before discovering them through credible in-game channels.
  - Diegetic pre-crisis warning events (`data/events/rival.json`) with mandatory 2-calendar-day response windows before rupture.
  - Tailored psychological counterplay scenes (`data/dialogue/rival_mira.json`, `rival_yuki.json`, `rival_rin.json`) evaluating trust rather than crude stat thresholds.
  - Replaced generic copy-pasted `guard_*` confrontations with route-specific character reactions.
  - Counterplay de-escalation and voluntary Kaito withdrawal when player maintains secure, attentive relationships.
- **Grounded Rumor Propagation Network (Gate D / Phase P5)**:
  - Adjacency diffusion model (`data/villager_network.json`) propagating rumors along 8 physical/social contact edges.
  - Structured claims (`data/rumor_templates.json`) with truth ratings (`true`, `partial`, `false`), origin events, and belief effects.
  - RumorManager (`js/core/RumorManager.js`) processing daily transmission rolls and unlocking Kaito intel upon hearing credible rumors.
  - Evidence-based debunking: false malicious rumors (e.g. Yuki plagiarism) can be refuted with authentic physical evidence (`manuscript_draft`), while true rumors cannot be erased with coins.
  - Player-perspective journal visibility: rumors are only noted once learned by the player.
- **Persistent Memories, Scars Lifecycle & Multi-Step Reconciliation (Gate D / Phase P6)**:
  - Milestone memory logging (`data/memories.json`, `MemoryManager.js`) tracking shared experiences and injuries.
  - Multi-step scar repair (`acknowledgment` -> `sincere_apology` -> `consistent_presence`) preventing magical amnesia.
  - Post-breakup and closure dialogue slices (`data/dialogue/reconciliation.json`) offering mature resolution without softlocks.
- **Legacy Save Compatibility & Warning/Counterplay Verification**:
  - Added configurable interval parameters `rivalryWarningIntervalDays: 2` and `rivalryCounterplayWindowDays: 2` in `data/config.json`.
  - Added runtime counterplay interval API `RivalManager.getCounterplayInterval(heroineId)`.
  - Created 11 legacy save fixtures (`tests/fixtures/legacy_saves.json`) covering un-met heroines with legacy 70 affection, near/rival flags, lost states, conflicting romance/loss flags, multi-heroine asymmetric states, and partial corruptions.
  - Added automated test suite `tests/legacy_migration_fixtures.test.js` validating all 11 fixtures and counterplay windows with 100% pass rate.
- **Psychological Romance Defect Resolution (OLD-01..07, NEW-01..11)**:
  - **NEW-01 (Happy Ending Default Overwrite)**: Gated `ending_damaged_bond_mira` on concrete scars/resentment/broken trust rather than unmodified default trust; confession & positive beats now advance trust so clean Mira routes cleanly conclude with `ending_mira`.
  - **NEW-02 (Invalid Map Teleports)**: Remapped `rival_warn_rin` to `hotel`, `event_reconcile_mira` and `promise_yuki_lighthouse_01` to `beach`; added build-time & test validation preventing invalid map destinations.
  - **OLD-01 & OLD-07 (Confrontation Relapse & Fracture Recovery)**: Added post-confrontation cooldown (`cooldownUntilDay`) preventing next-day relapse; allowed multi-cycle re-escalation with new warning windows; enabled meaningful contact & reconciliation recovery in `fractured` state.
  - **OLD-03 & OLD-04 (NTR Gating & Safe Migration)**: Gated `ntr_mira`, `ntr_yuki`, `ntr_rin` on established attachment (`aff >= 35`), earned warning (`flag.warned_rival_*`), and canonical `fractured` phase; preventing instant unannounced NTR on legacy v1 migration.
  - **OLD-05 (Journal Titles & Notifications)**: Added localized titles and notification toasts to all Kaito warning entries and rival action logs.
  - **OLD-06 (Contact Deduplication)**: Implemented stable action ID tracking (`day_slot_heroine_kind`) to prevent double-counting influence reduction or contact counts across duplicate calls in the same slot.
  - **NEW-03 (Organic Promises, Rumors & Memories)**: Added in-game story dialogue triggers and `WorldTick` scheduling for promises (Mira clinic, Yuki manuscript, Rin arcade), rumors (plagiarism, injury, arcade), and memories (milestones & disclosures).
  - **NEW-04 (Reconciliation Status Fix)**: Corrected reconciliation event conditions from impossible enums (`fractured`, `resentful`) to valid statuses (`strained`, `broken`, `reconciling`).
  - **NEW-05 & NEW-08 (Unified Scars & Reconciliation Sync)**: Unified scar storage and repair lifecycle between `RelationshipManager` and `MemoryManager`; completing 3-step repair updates relationship status to `reconciled` and clears active scar predicates (`hasScar === false`).
  - **NEW-06 (Rumor ID Normalization)**: Normalized template ID and instance ID lookups across `learnByPlayer`, `debunk`, and predicate checks, ensuring debunking with valid evidence succeeds.
  - **NEW-07 (Promise Completion Guards)**: Hardened `PromiseManager.complete` to strictly validate scheduled day, slot, and map location, rejecting premature or misplaced generic script calls.
  - **NEW-09 (Confession & Status Coherence)**: Added authoritative `relstate <h> dating` and trust/security progression to confession scenes, with automated flag-to-status coherence invariants.
  - **NEW-10 (Villager Network NPC Grounding)**: Added explicit character definitions and town locations for `kenji`, `tanaka`, and `patron` in `data/villagers.json`.
  - **NEW-11 (Semantic Cross-File Data Validation)**: Extended `tests/validator.js` with cross-file semantic checks covering event/promise maps, status/phase enums, and villager network nodes.
  - **Regression Test Suite (`tests/defects_regression.test.js`)**: Added 11 automated test cases verifying each defect fix, integrated into `tests/run_all.js` with 100% pass rate across all 9 test suites.
- **Narrative Pacing & Consequence Endings (Gate E / Phase P7 & P8)**:
  - 3 new consequence ending variations in `data/endings/consequences.json`:
    - `ending_damaged_bond_mira`: Romantic union that honestly acknowledges emotional scars and fragile trust.
    - `ending_bittersweet_closure`: Dignified parting with mutual respect and peaceful closure.
    - `ending_self_inflicted_loss`: Unflinching consequence of repeated broken commitments and chronic neglect.
  - Full Vietnamese translations for all new dialogues and endings in `data/strings/vi.json` (2,043 localized strings).
  - 140-run batch simulation suite (`tests/balance_sim.js`) across 7 distinct playstyle policies with 0 softlocks, 0 crashes, 0 NaNs.
  - Complete balance analysis and empirical takeaway documentation in `docs/BALANCE.md`.

## [Version 2.0.0-GateB] - 2026-11-04 (Gate B: P2 + P3)

### Added
- **Relationship Psychology System (`js/core/RelationshipManager.js`)**:
  - Implemented 4-dimensional relationship metrics (`trust`, `security`, `resentment` along with `affection`).
  - Heroine-specific psychological profiles (`data/relationship_profiles.json`) with data-driven sensitivity to pity, courage, privacy, and authenticity.
  - Emotional scars tracking (`scar` command, lasting impact on rapport).
  - Status transition invariants preventing broken/lost relationships from jumping to romance without reconciliation.
- **Promises & Commitments System (`js/core/PromiseManager.js`)**:
  - Full promise lifecycle (`offered`, `accepted`, `declined`, `completed`, `canceled`, `missed`).
  - 8 distinct promise scenarios across heroines and cross-route conflicts (`data/promises.json`).
  - Automatic calendar conflict detection when player accepts overlapping commitments.
  - Daily deadline resolution with distinct consequences for honest cancellations vs no-show betrayals.
- **Player Interface Extensions**:
  - Added new **Calendar Tab (`tab.calendar`)** to the in-game phone displaying upcoming commitments, locations, deadlines, and conflict warnings.
  - Added qualitative psychological summaries and scar indicators to the Relationships (Hearts) phone page.
- **DSL Extensions**:
  - Condition paths: `rel.<h>.<trust|security|resentment>`, `rel.<h>.status`, `rel.<h>.has_scar.<id>`, `promise.<id>.status`, `promise.has_conflict`.
  - Effect commands: `rel <h> <metric> <n>`, `relstate <h> <status>`, `scar <h> <scarId>`, `promise <id> <action>`.
- **Regression Test Suite**: Added `tests/p2_p3_psychology_promises.test.js` covering metrics, clamping, scars, conflicts, deadlines, and save/load roundtrips.

## [Version 2.0.0-P1] - 2026-11-04 (Gate A: P0 + P1)

### Fixed
- **Starting Affection Defect**: Removed hardcoded `affection = 70` override in `GameState.newGame()`. Initial affection is now read from `data/config.json` (`initialAffection: 0`).
- **Un-met Heroine Rivalry Defect**: Removed compressed blind `knowledge.pull` accumulation from `GameState.stepSlot()`. Kaito no longer targets or penalizes heroines the player has not met.
- **Premature Day 4 Loss**: Rivalry now requires proper eligibility, interest building, and minimum escalation pacing with a mandatory warning before severe crisis.
- **Milestone Preemption**: Story milestones (`group_festival`, `group_beach`, `group_fireworks`) elevated to priority 100, preventing them from being displaced by crisis events.
- **Day 14 Dilemma Gating**: Added `flag.met_*` checks to dilemma events so they do not trigger for un-met heroines.
- **Grinding Abuse**: Repeat talks on the same day no longer grant infinite affection.

### Added
- **Modular Project Structure**: Extracted data into `data/` (48 files) and JS into `js/core/` and `js/game/`.
- **Build Pipeline**: Created `tools/build.py` and `tools/build.js` for standalone single-file bundling.
- **Headless Test Harness**: Created `tests/harness.js` and `tests/validator.js` running in Node.js (via `node.bat`).
- **RivalManager (`js/core/RivalManager.js`)**: Implemented autonomous, eligible rivalry phases (`dormant`, `observing`, `courting`, `threatening`, `fractured`, `won`, `withdrawn`).
- **WorldTick (`js/core/WorldTick.js`)**: Deterministic daily tick pipeline executing on each new day rollover.
- **Meaningful Contact Tracking**: Centralized `recordMeaningfulContact` in `Flow.js` for talks, gifts, outings, and story events.
- **Save Migration v1 -> v2 (`js/core/SaveManager.js`)**: Safe schema migration preserving existing affection while populating structured relationship and rival records.
- **Automated Regression Test Suite**: `tests/p0_baseline.test.js`, `tests/p1_rivalry.test.js`, and `tests/run_all.js`.
