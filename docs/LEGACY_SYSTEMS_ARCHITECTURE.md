# Three Seasons: One Summer — Legacy Systems Architecture

> **Historical document, preserved as-is.** This describes the shipped V2 legacy
> runtime (`js/`, `data/`, single-file HTML) and its systems. It is not the
> architecture of the new `src/` tree. R01's architecture is
> [`docs/ARCHITECTURE.md`](ARCHITECTURE.md). Its data-file count (62) is itself a
> known legacy inaccuracy; the audited bundle has 69 records
> (`docs/FEATURE_INVENTORY.md`).

## 1. Overview & Build Pipeline
`Three Seasons: One Summer` is a data-driven visual novel / RPG dating sim running in both standard modern web browsers (HTML/Canvas/WebGL) and headless Node.js test harnesses.

### Source Structure
- `data/`: 62 JSON data files (config, characters, dialogues, events, schedules, relationship_profiles, promises, rival_actions, rumor_templates, villager_network, memories, endings, strings/vi.json, etc.).
- `js/core/`: DOM-free core logic (util, Strings, Conditions, DataStore, GameState, AffectionManager, RelationshipManager, PromiseManager, RivalManager, RumorManager, MemoryManager, WorldTick, Effects, DialogueManager, EventManager, SaveManager, EndingManager, Flow).
- `js/game/`: Rendering, UI, audio, and minigames (Art, Anime, Render25, Models, Render3D, FirstPerson, Living, Collect, FX, Input, World, UI, Screens, MiniGames).
- `tools/`: Build and extraction tools (`build.py`, `build.js`, `modules.json`, `header.html`, `footer.html`).
- `tests/`: Automated headless test suites (`harness.js`, `validator.js`, `p0_baseline.test.js`, `p1_rivalry.test.js`, `p2_p3_psychology_promises.test.js`, `p4_kaito_planner.test.js`, `p5_p6_rumors_reconciliation.test.js`, `balance_sim.js`, `run_all.js`).

### Build Command
```bash
python tools/build.py "Three Seasons_ One Summer.html"
# or
node tools/build.js "Three Seasons_ One Summer.html"
```

## 2. Psychological Romance & Dimensions
In addition to 0–100 `affection`, every heroine tracks three distinct psychological dimensions `[0, 100]`:
- `trust`: Belief that player's words match actions. Governs confession durability, accusation belief, and recovery.
- `security`: Sense of reliability and emotional priority. Mitigates vulnerability to Kaito and player absence.
- `resentment`: Accumulated hurt/anger. Triggers conflict, scars, withdrawal, and eventual rupture.

### Scars
Durable injury records (`scars`) that persist across time and affection increases. Scars cannot be healed by simple gifts or apologies and require multi-stage reparation (`acknowledgment` -> `sincere_apology` -> `consistent_presence`).

## 3. Promises & Commitments Pipeline
Explicit commitments managed by `PromiseManager`:
- Status lifecycle: `offered` -> `accepted` / `declined` -> `completed` / `missed` / `canceled`.
- Calendar conflict detection: flags overlapping commitments on the same day and slot.
- Attendance completion: requires verified event/action attendance.
- Overdue resolution: automatically detects missed deadlines on day rollover and applies severe trust/resentment consequences.

## 4. Time Progression & Daily Tick Pipeline
When advancing to a new day (`slot 3` -> `slot 0`), `GameState.stepSlot()` triggers `TS.WorldTick.onNewDay(day)`:
1. **Promise Deadlines** (`TS.PromiseManager.resolveDeadlines`): Process overdue accepted commitments.
2. **Relationship Psychology** (`TS.RelationshipManager.dailyTick`): Update neglect and passive security/resentment drifts.
3. **Rival Progression** (`TS.RivalManager.dailyTick`): Plan and execute Kaito's autonomous actions.
4. **Rumor Network** (`TS.RumorManager.dailyTick`): Propagate gossip across villager links.
5. **Autosave**: Persist game state safely.

## 5. Autonomous Kaito Planner & Route Differentiation (Phase P4)
Kaito operates with an autonomous utility planner (`RivalManager` + `data/rival_actions.json`):
- **Utility Scoring**: Evaluates heroine compatibility, relationship vulnerabilities, known player neglect, risk/cost, and knowledge prerequisites.
- **Intel & Privacy Gating**: Kaito cannot act on private secrets (e.g., Rin's hidden retro arcade visits) until credible knowledge is acquired through gossip or witness events.
- **Visible Escalation**: Phases advance through `dormant` -> `observing` -> `courting` -> `threatening` -> `fractured` -> `won` / `withdrawn`.
- **Pre-crisis Warning & Window**: Contextual warning issued with at least a 2-calendar-day response window before severe rupture.
- **Counterplay & Route Differentiation**:
  - *Mira*: Respect autonomy, truthful presence, non-pity support.
  - *Yuki*: Respect privacy, engage sincerely with writing, repair breached trust.
  - *Rin*: Honest support of independence, avoid status performance and class hostility.

## 6. Rumor Network & Misinformation (Phase P5)
Information propagates along a grounded adjacency network of villagers (`data/villager_network.json`):
- **Plausible Transmission**: Gossip spreads along physical and social links (e.g., Lan <-> Kenji, Tanaka <-> Yuki, Patron <-> Kaito).
- **Indelible Truth vs Rebuttable Falsehood**: Malicious false rumors (e.g., Yuki plagiarism) can be debunked with authentic documentary evidence (`manuscript_draft`). True rumors cannot be erased by spending coins.
- **Diegetic Intel Channels**: Kaito only discovers hidden heroine secrets when rumors successfully propagate to him through network links.

## 7. Persistent Memories & Reconciliation (Phase P6)
- **Milestone Memories**: Stable IDs recording shared experiences, injuries, and commitments (`data/memories.json`).
- **Ordered Repair**: Scars require multi-stage reparation without magical amnesia.
- **Closure & Post-Breakup Content**: Rather than softlocks, broken routes open mature closure dialogues and bittersweet resolution paths.

## 8. Narrative Pacing & Consequence Endings (Phase P7)
- **Act I–IV Pacing**: Structured 30-day progression preserving milestones (Festival Day 10, Beach Day 20, Fireworks Day 30) at priority 100.
- **Consequence Endings**:
  - `ending_damaged_bond_mira`: Romantically together, but trust remains fragile and the ending acknowledges scars.
  - `ending_bittersweet_closure`: Player and heroine part with dignity, mutual respect, and peaceful resolution.
  - `ending_self_inflicted_loss`: Player confronts the inevitable result of repeated broken promises and neglect.
