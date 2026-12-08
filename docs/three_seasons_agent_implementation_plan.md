# Three Seasons: One Summer — Psychological Romance Systems Overhaul

**Implementation specification for a coding agent**  
**Version:** 1.0 · 4 November 2026  
**Source of truth:** The supplied `Three Seasons_ One Summer.html` and, if provided separately, its original source tree.  
**Priority:** A stable, finished, playable 30-day game — not a prototype or an architectural essay.

---

## 0. Agent instructions — READ FIRST

You are acting as the lead gameplay engineer, narrative-systems designer, and QA engineer on **Three Seasons: One Summer**, an existing HTML/JavaScript, data-driven, 30-day seaside dating-sim RPG. **Implement changes to the working game, not just recommendations.** The requested direction is **tense, psychologically complicated romance, rivalry, jealousy, rumors, broken promises, and lasting consequences**. This is intentionally *not* an idyllic, consequence-free dating sim.

### Non-negotiables

1. **Preserve the running game.** Keep existing exploration, maps, 2D/2.5D/3D/first-person modes, heroine schedules, dialogue renderer, minigames, weather, shopping, NPC friendship, collectibles, inventory, localization, save/load, and 30-day structure operational.
2. **Inspect the code first.** Locate the real source of each existing module. The supplied HTML is a standalone bundle: it embeds `window.TS_DATA` (48 JSON documents) and 28 named JS modules. If an original `js/`, `data/`, `tools/`, and `docs/` tree is available, edit that and regenerate the bundle using the project's actual build command. If **only the HTML exists**, extract/organize the embedded code/data without rewriting them from scratch, then return an independently playable, self-contained HTML artifact in addition to any extracted source. Do not assume missing repo files exist.
3. **Keep content data-driven.** New events, dialogue branches, tuning weights, schedules, and endings belong in JSON or equivalent project data, not hardcoded inside UI functions. Maintain the current Conditions + Effects + DialogueManager conventions, extending them compatibly.
4. **No magical omniscience.** Kaito, heroines, villagers, and player should act based on information they could plausibly know, not hidden global flags. Information transfer must be modeled or explicitly scripted.
5. **High stakes, not arbitrary punishment.** Harsh irreversible outcomes are welcome, but require understandable antecedents, discoverable warning signs, and at least one meaningful opportunity to respond (unless caused by a deliberate irreversible player action). No unexplained day-4 instant defeat.
6. **Fictional all-ages romance.** Keep romantic and dramatic content non-explicit. Psychological tension, humiliation, rejection, betrayal, and moral conflict can exist without explicit sexual content.
7. **Determinism + recoverability.** Seeded or keyed random systems must reproduce on save/load. Preserve existing saves via schema migration. Do not silently zero old progress.
8. **Work in vertical slices.** After each phase, run tests and ensure the game still starts, can advance a day, can interact, can save/load, and can reach a valid ending. Never leave a phase half-wired to the UI.
9. **Do not ask for confirmation for ordinary implementation choices.** Choose conservative defaults, record them in `docs/BALANCE.md`, and proceed. Where an optional late-phase feature is too large, ship a sound minimal implementation and explicitly report the remaining scope.
10. **Deliver actual updated code, a playable build, automated tests, a concise changelog, and an issues/limitations note.** Avoid only returning pseudocode.

### Product vision

> The real antagonist is not always Kaito. It can be the player's unreliability, pride, secrecy, greed, fear of rejection, or failure to be present. Winning a contest does not guarantee trust; losing a contest does not make someone unworthy of love.

The player should feel **pressure from competing demands**, **uncertainty about what people believe**, and **fear of irreversible damage**, while still understanding **why** outcomes occurred when revisiting the journal or ending.

---

## 1. What already exists — preserve and extend

This section is based on direct inspection of the supplied HTML. Verify the corresponding source files if a source tree is available.

### Current architecture / module touchpoints

| Existing module | Current role | Expected change |
|---|---|---|
| `js/core/GameState.js` | Playthrough state, day/slots, stats, flags, affection, serialization, condition resolution | Persistent relationship/rival/promise/rumor/memory state; robust tick orchestration; new resolvers |
| `js/core/AffectionManager.js` | 0–100 affection, stages/hearts, tag-weighted dialogue, gifts | Preserve public interface; delegate deeper relationship changes to new service |
| `js/core/Conditions.js` | JSON-friendly expression DSL | Add validated numeric and boolean paths for new state |
| `js/core/Effects.js` | String effects such as `aff`, `tag`, `flag`, `time` | Add validated relationship/promise/rumor/memory commands |
| `js/core/EventManager.js` | Trigger checks, cooldowns, priority, seeded per-slot rolls | Rival event arbitration, warning/cooldown rules, prevent forced-event starvation |
| `js/core/DialogueManager.js` | JSON dialogue graph, choice effects, mini-game routing | Reuse unchanged where possible; add conditions/effects rather than a new dialogue engine |
| `js/core/Flow.js` | Talks, gifts, outings, activities, clock progression, event settling | Centralized action records, attendance, promise resolution, world ticks |
| `js/core/SaveManager.js` | Three manual slots plus autosave, current save format v1 | Increment schema version, migrate old saves safely, round-trip nested states |
| `js/core/EndingManager.js` | Priority-based ending selection | Resolve composite relationship states and new endings deterministically |
| `js/core/DataStore.js` | Loads JSON by directory and validates some content | Add registration/loading for new data categories and schema validation |
| `js/game/UI.js`, `Screens.js` | HUD, relationship page, journal, phone, dialog and menus | Promises/calendar, known rumors, relationship signals, notification and optional accessibility controls |
| `js/game/World.js`, `Living.js` | World, NPCs, ambience and interaction | World-visible rival/NPC behaviors based on schedules/flags; preserve modes |

New recommended small DOM-free modules: `RelationshipManager.js`, `PromiseManager.js`, `RivalManager.js`, `RumorManager.js`, `MemoryManager.js`, `WorldTick.js` (plus optional `StressManager.js`). Reuse existing `TS.*` namespace and event emitter. Avoid making them depend on canvas, DOM, or `window` when tests can run in Node.

### Data already available

- 3 heroines: Mira (competitive runner, injured knee, fear of being left behind), Yuki (quiet librarian, secret novel, fear of being judged), Rin (hotel heiress, secret arcade hobby, family expectations).
- 30 days, four slots/day, weather and fixed group events around days 10, 20, 30.
- 7 maps, 14 villagers, heroine schedules, gift preferences and weighted conversation tags.
- Scripted rivalry material: `guard_*`, `ntr_*`, `snap_*`, `after_*`, `haunt_*`, `toast_*`.
- 12 existing ending definitions, some happy, some devastating.
- In-file `window.TS_DATA` bundle plus modular source markers (`/* js/core/... */`, etc.).

### Confirmed high-priority defects / inconsistencies

1. In `GameState.newGame`, `this.affection[h] = 70` is forced for Mira, Yuki, and Rin, even though `defaults()` starts them at zero. This bypasses intended progression and unlock assumptions. **Remove only for new games**; preserve current affection values in migrated saves.
2. `GameState.stepSlot()` contains a compressed `try { ... } catch(e){}` block that increments Kaito-related `knowledge.pull` for **all characters each new day**, including un-met heroines. `near_*` becomes possible at pressure >=3; `rival_*` at >=6. Remove this logic from GameState and move it into a tested system with eligibility checks.
3. `events/group.json` enables `ntr_*` at `day >= 4` with rival flag, evening and `!committed`. Combined with #2 it can produce very early, weakly motivated catastrophe. Add an actual escalation phase, evidence, pacing and recovery choices.
4. The existing `startTalk()` updates `talkedToday`, but `Flow.startEvent()` and `startOuting()` do not consistently record meaningful attention; attending a major event can still be treated as neglect. Implement **one shared action/attention recorder** for compatible events, outings, conversations, gifts and promises.
5. Existing `guard_mira`, `guard_yuki`, `guard_rin` and their failure variants use near-identical confrontation content. Rewrite strategy, emotion, and reaction by heroine; avoid mass copy/paste.
6. Day-14 dilemma conditions check only `aff.* >= 30`. With new-game affection 70, even un-met heroines qualify. Require actual encounters and mutually relevant attachments/commitments.
7. `SaveManager` labels saves as version 1 but lacks an explicit schema migration pipeline; `GameState.deserialize()` only fills missing defaults. Add versioned migration for new nested state and corrupted/partial save protection.
8. A number of forced events have high priority. Without event arbitration/quotas, repeated crisis events may displace intended story beats. Establish a maximum non-critical rival/rumor crisis frequency and unskippable milestone priority order.

**Scope note:** These are observable code facts; exact runtime severity must be confirmed by agent-created tests before and after modifications.

---

## 2. Target systems architecture

### 2.1 Persistent state (recommended v2 schema)

Keep `GameState.affection` and legacy flags for backward compatibility, but introduce explicit nested records for richer mechanics:

```js
relationship: {
  mira: { trust: 50, security: 50, resentment: 0, commitment: 'none',
          status: 'unmet', scars: [], lastMeaningfulContactDay: null,
          neglectDays: 0, lastRepairedDay: null },
  yuki: { /* same fields */ },
  rin:  { /* same fields */ }
},
rival: {
  mira: { phase: 'dormant', interest: 0, influence: 0, intel: [],
          strategy: 'none', lastActionDay: null, warningCount: 0,
          confrontationOutcome: null },
  yuki: { /* same fields */ },
  rin:  { /* same fields */ },
  kaitoReputation: 50,
  lastDailyTickDay: 0
},
promises: { byId: {}, history: [] },
rumors: { byId: {}, knownTo: {}, history: [] },
memories: { byId: {}, witnessed: [], evidence: [] },
stress: { value: 0, energy: 100 }, // Optional late phase
worldLog: [],
schemaVersion: 2
```

Keep arrays small, bounded, serializable, and plain JSON. Relationship numeric attributes are integers `[0,100]`. Allowed relationship `status`: `unmet`, `acquaintance`, `close`, `dating`, `strained`, `broken`, `reconciling`, `reconciled`, `lost`. Define exactly how it differs from romance/commitment flags and which is canonical.

**Canonical vs legacy:** New managers own canonical state; legacy flags (`met_*`, `near_*`, `rival_*`, `lost_*`, `romance_*`, `committed`) remain as **synchronized compatibility aliases** while existing JSON depends on them. Never allow alias and canonical state to contradict one another. Use a single transition function to change both.

### 2.2 A single deterministic time-advance pipeline

Replace implicit scattered daily updates with an explicit ordered pipeline. Example:

```text
Player action completed
  -> validate preconditions + pay time/resource cost once
  -> record action/attendance + relevant witnesses
  -> apply dialogue effects / minigame results
  -> finish current slot
  -> if advancing to new day:
       1. expire/resolve due promises (completed, missed, canceled)
       2. update trust/security/resentment/neglect
       3. plan + resolve rival actions for eligible relationships
       4. propagate eligible rumors along NPC connections
       5. unlock aftermath/repair/milestone events
       6. record journal signals and world log
       7. refresh schedules, then autosave
  -> display at most one dominant immediate crisis event,
     queue remaining major events deterministically
```

The engine may place daily ticks earlier or later if architecture requires, but document exactly when they happen. Every tick/action needs a stable deduplication key (e.g. `day:eventId`) to prevent duplicate penalties on reload or repeated screen entry. No direct random `Math.random()` for gameplay: use existing seeded RNG or stable hash keys, persisting needed state.

---

## 3. Phase P0 — Stabilize baseline and build a regression harness (MANDATORY)

### Implementation tasks

- Inventory actual source tree and bundle. Record module dependency order; determine the true build command. Confirm which JS files/data JSON exist outside HTML.
- Create a clean baseline commit/backup and produce a working standalone playable build before changing logic.
- Add a Node-based **headless simulation harness** that initializes the real `DataStore`, `GameState`, `Flow`, `Conditions`, `Effects`, `DialogueManager`, `Events`, and `Endings` without browser rendering. Reuse modules; do not reimplement game rules inside tests.
- Add helpers to start a deterministic new game, run an action/choice, jump or advance a slot safely, resolve a full dialogue graph, and run to day 30. Mini-game outcomes may be injected for testing.
- Snapshot baseline known outcomes, event logs, day counters, and save/load round-trips.
- Implement a data validator that checks event IDs, target dialogue existence, branch targets, valid effects, valid condition variables, endings IDs, schedules/maps, unreachable dialogue nodes (warn), duplicated IDs (error), and future schema keys.
- Add one smoke test per map/mode boundary where browser rendering is required, and a browser run-through of starting a game, moving/talking, using phone, save/load, and reaching an ending.

### Acceptance tests

- New game starts without JS exceptions and moves from day 1 to day 2.
- Every included dialogue graph loads; every referenced event/dialogue/ending exists.
- Save/load produces identical seeded future outcomes for a selected scenario.
- The standalone HTML still works without live JSON fetching or external services.
- All three world render modes remain operable (manual browser smoke test; automated where feasible).

---

## 4. Phase P1 — Correct starting balance, eligibility and rivalry progression

### Requirements

1. Remove hardcoded `affection=70` override **for new games**. Initial affection should be set by `data/config.json` (`initialAffection`, default zero). Existing saves retain their actual values. Ensure first meetings and early events still progress naturally.
2. Add `met`/eligibility gates: rivalry with heroine `h` cannot enter `observing` until the player actually meets `h` **and** creates an identifiable attachment (default: at least one meaningful interaction after the first meeting, or affection >= a configurable value). Kaito can meet her earlier in world fiction but should not penalize a non-existent relationship.
3. Replace `pull` auto-increment with a deterministic phase progression:
   - `dormant`: no active contest; Kaito may be seen as ordinary villager.
   - `observing`: early subtle interest, negligible or zero direct affection decay.
   - `courting`: Kaito starts active, visible behaviors; opportunities to counter.
   - `threatening`: meaningful risk, warnings, heroine-specific confrontation.
   - `fractured`: bond strained; breakup/defection becomes possible after justified triggers.
   - `won` / `withdrawn`: resolved route state; no daily harassment loop.
4. Separate **Kaito influence** from **heroine's feelings about the player**. Rising influence must not silently equal instantaneous 100-point affection loss.
5. Use configurable soft thresholds (not hardcoded across modules) and a **minimum amount of time between escalation stages**. As a starting balance: at least one contextual warning before severe fracture and at least two calendar-day opportunities to react after a warning. Treat numbers as tunable and regression-test them.
6. The day-10/20/30 group events must remain reachable regardless of Kaito. Prevent crisis events from indefinitely consuming all evening slots. Define a fixed arbitration priority for story milestones and queue lower-priority crises.
7. Fix action attendance: `recordMeaningfulContact(heroine, kind, day, slot)` called for actual story encounters, normal talk, outings, successful promise attendance, and potentially gift exchanges. Determine whether first meetings count as meaningful contact (recommended yes, but without letting first meetings auto-win rivalry).
8. Limit grinding: repeat talk/gifts in the same day have diminished influence; major emotional wounds cannot be repaired by only spam-gifting.

### Acceptance tests

- A heroine never met by the player does not enter Kaito's punitive rival state and is not lost by day 4.
- A newly met heroine cannot be lost without required warning, elapsed response window, and player-relevant causes.
- Focusing on one route can yield a legitimate romance ending before day 30.
- Neglecting an established high-attachment bond can still lead to a devastating loss.
- Existing day-10/20/30 festival/beach/fireworks events fire exactly once.

---

## 5. Phase P2 — Relationship Psychology (CORE FEATURE)

### Design requirements

Introduce four relationship dimensions, all `[0,100]`, in addition to the existing affection system:

| Metric | Meaning | Gameplay implication |
|---|---|---|
| `affection` (existing) | Emotional attraction and fondness | Romance gate, tenderness, willingness to spend time |
| `trust` | Belief that player's words match actions | Recovery, whether accusations are believed, confession durability |
| `security` | Sense of reliability and priority | Susceptibility to absence and comparison with Kaito |
| `resentment` | Accumulated hurt/anger | Delayed conflicts, refusal, scars, eventual rupture |

The **same event should not affect all four identically**. A heroic but dishonest act may increase affection while decreasing trust; apologizing honestly may improve trust but not remove resentment. Good gifts can improve affection but cannot by themselves erase scars.

### Heroine-specific profiles (data-driven)

`characters/mira.json` (or separate `relationship_profiles.json`):
- Strong positive response to courage, showing up, healthy competition, honest discussion.
- Particularly sensitive to pity, patronizing language, abandoning plans, secrecy about injuries.
- May express hurt through anger or competitive provocation before admitting insecurity.

`characters/yuki.json`:
- Positive response to respect for silence, listening, keeping confidence, thoughtful intellectual discussion.
- Strong response to sharing private manuscripts without permission, public embarrassment, repeated interruption.
- May withdraw quietly; signs appear in schedule, dialogue length, and willingness to share her writing.

`characters/rin.json`:
- Positive response to authenticity, respecting her independence and secret hobbies, resisting status games.
- Strong response to performative flattery, public exposure of secrets, dishonesty, letting others dictate her choices.
- May hide vulnerability behind sharp language; family reputation complicates her public behavior.

### Implementation

- Add a DOM-free `RelationshipManager` API: `get(h)`, `apply(h, deltas, cause, context)`, `recordContact(h, context)`, `transition(h, state, cause)`, `scar(h, scarId)`, `canRepair(h, action)`, `dailyTick(day)`, `summary(h, viewerKnowledge)`.
- Make changes atomic and clamp after all deltas; do not allow `NaN` or missing heroine IDs. Emit one consolidated relationship event containing before/after/cause for journal and tests.
- Extend `Effects` commands, for example:
  - `rel mira trust 5`
  - `rel yuki resentment 10`
  - `rel rin security -8`
  - `scar yuki leaked_manuscript`
  - `relstate mira strained`
- Extend `Conditions` with `rel.mira.trust >= 60`, `rel.yuki.resentment >= 45`, `rel.rin.status == strained`. Update both syntax validation and resolver; **avoid supporting arbitrary JS evaluation**.
- Introduce diminishing-returns recovery, with a cooldown after a significant betrayal. Trust must be rebuilt through repeated actions on different days, not a single high-affection choice.
- Define `relationshipStatus` transition invariants (e.g., `unmet` cannot jump directly to `dating` without route progression, `lost` remains meaningful even if affection > 0).

### Visibility / interface

Do **not** turn the game into four transparent meters by default. Show affectionate stage and **qualitative cues** such as “She seems guarded,” “Your last promise still bothers her,” or “She has been harder to reach.” A configurable accessibility/diagnostics option may display exact numbers for testing.

### Acceptance tests

- 90 affection + 15 trust does not behave identically to 90 affection + 85 trust.
- A damaging broken promise can trigger resentment and change later dialogue even if affection stays high.
- An apology can increase trust without resetting resentment/scars.
- Changes survive save/load and are reflected in conditions and UI.

---

## 6. Phase P3 — Promises, conflicting commitments and deadlines (CORE FEATURE)

### Gameplay loop

Heroine/NPC story dialogue can create **explicit commitments** with due day and one or more allowed slots; the player can accept, negotiate if scripted, decline, attend, cancel early, or miss. Conflicting obligations must be visible through in-world calendar/phone but not automatically solvable.

**Example:** Mira requests an evening visit during knee recovery, Yuki asks to read her draft that same slot, and Rin has a family recital. Multiple invites can co-exist, but choosing one has consequences for the others. A player should be able to foresee the conflict before accepting a second overlapping promise.

### Data schema example

```json
{
  "id": "promise_mira_clinic_01",
  "owner": "mira",
  "label": "Be there after the clinic",
  "createdDay": 11,
  "dueDay": 13,
  "slots": ["evening"],
  "place": "beach",
  "status": "accepted",
  "importance": "high",
  "completionCond": ["flag.attended_mira_clinic"],
  "effectsOnComplete": ["rel mira trust 8", "rel mira security 6"],
  "effectsOnMiss": ["rel mira trust -12", "rel mira resentment 10"],
  "effectsOnCancel": ["rel mira trust -4"]
}
```

This is a **proposed format**, not existing source syntax. Integrate using registered data templates and validated effects rather than storing mutable story definitions in GameState.

### Implementation tasks

- `PromiseManager`: `offer(templateId)`, `accept(id)`, `decline(id)`, `cancel(id)`, `complete(id, sourceAction)`, `resolveDeadlines(day, slot)`, `conflictsWith(id)`, `list(status)`. Promise IDs must be unique per occurrence; history bounded.
- Distinguish declined invitation from accepted-then-broken promise. Early honest cancellation should usually hurt less than no-show; some characters may nevertheless resent cancellations.
- Define “completed” based on **actual event attendance**, not simply entering the correct map. Complete via explicit event/action ID and prevent repeated completion.
- Update phone Calendar tab: upcoming commitments, day, slot, location, conflict warning, whether time can be renegotiated; use existing UI patterns and translations.
- Add dialogue `promise <templateId> offer|accept|decline|complete|cancel` effects (or an equivalent single validated API) and `promise.<id>.status` condition support. Adapt validator and localization.
- Add 2 significant scheduled promise arcs per heroine and 1 cross-route scheduling conflict (7 scenarios minimum) with dialogue branches for kept, canceled, and missed promises.

### Acceptance tests

- Promises resolve exactly once at the correct boundary; no double penalty if loading at midnight.
- A commitment can be saved on day 12, loaded, and kept on day 13.
- Accidental map visits cannot count as completion.
- Two simultaneous high-importance invites result in a meaningful tradeoff, not unavoidable failure of both.
- Missed commitments affect later character behavior and are visible in journal.

---

## 7. Phase P4 — Kaito as an autonomous, informed rival (CORE FEATURE)

### Core design

Kaito is a recurring autonomous actor with a daily **plan/act/observe** loop, not merely a time bomb. He has limited daily action budget, partial information, changing strategy, and heroine-specific interactions. He may be sincere, opportunistic, insecure, or manipulative depending on route and observed history; avoid reducing all routes to the same evil-villain monologue.

### State + action selection

Per heroine, track `interest`, `influence`, `strategy`, `lastActionDay`, `intel`, `phase`, `warnings`, and `outcome`. Suggested actions (each with cost/preconditions/cooldown):

- `friendly_contact`: ordinary socialization; low impact, visible if nearby.
- `shared_interest`: join Mira's training, discuss Yuki's writing, visit Rin's piano/arcade interests **only if he learned them**.
- `reliable_presence`: show up for an obligation the player missed; high impact when relationship security is low.
- `social_positioning`: improve Kaito's standing with trusted villagers/family, affecting how his reputation is reported.
- `suggest_doubt`: exploit an actually witnessed rumor or discrepancy, never information he couldn't plausibly know.
- `challenge_player`: initiate a contextual confrontation with different routes by heroine.
- `withdraw`: pause or end pursuit when rejected or when cost/relationship context justifies it.

Use a readable deterministic **utility scoring** rule (not an opaque LLM dependency), e.g.

```text
utility(action) =
  heroine-compatibility
  + knowledge-match
  + opportunity/availability
  + known player neglect
  + relationship vulnerability
  - current risk/cost
  - repeat-action cooldown penalty
```

Tie-break with existing seeded RNG; ensure each run is replayable from a save. One or at most two consequential Kaito actions per day total, subject to balancing. **Do not update all three heroines with guaranteed passive Kaito wins every midnight.**

### Fairness / counterplay

- Kaito earns interest by actual actions and relationship context. He can lose if he behaves badly or the heroine prefers independence.
- Introduce early **diegetic warning signs**: villagers mentioning joint activities, missing appointments, dialogue tone, calendar changes, Kaito presence in a map. Not all information must be guaranteed true.
- At a threatening phase, offer meaningful counterplay: honest discussion, fulfilling a promise, confronting misinformation, withdrawing from unhealthy competition, or making a deliberate commitment.
- Avoid forced physical aggression or possessive control as a reliable optimal strategy. Sometimes confrontations or accusations should **lower trust**, even if they diminish Kaito's immediate influence.
- A heroine is never treated as an object to be won through a contest alone. Her own agency and priorities contribute to final outcomes.

### Route differentiation

| Heroine | Kaito's likely route | Best player counterplay | Distinct failure form |
|---|---|---|---|
| Mira | Shared training, reliably present at difficult physical/emotional moments | Respect autonomy, truthful presence, non-pity support | She chooses someone who showed up; anger at abandonment |
| Yuki | Read/listen to her writing, keep quiet confidences, give her attention | Respect privacy, engage sincerely, repair breached trust | Withdrawn intimacy, manuscript access lost |
| Rin | Earn family credibility, recognize her secret ordinary self | Honest support of independence, avoid status performance | Public vs private loyalty, family pressure conflict |

### Story implementation

- Preserve existing `guard_*`, `snap_*`, `ntr_*`, `after_*`, `haunt_*`, `toast_*` IDs where possible but rewrite activation conditions and relevant scenes. Introduce **new pre-crisis scenes** specific to heroine and day/phase.
- Existing catastrophic `ntr_*` content can remain as an extreme route outcome — not the default outcome of merely missing 1–2 interactions.
- Replace generic guard dialogue with distinctly plausible character reactions. Allow counterplay that fails because player lacks trust, not only because a stat number is too low.
- Maintain room for an outcome where **Kaito wins fairly** and an outcome where the **player exposes harmful behavior but still doesn't regain the heroine**.

### Acceptance tests

- Identical saves/seeds/action sequences yield identical Kaito decisions.
- Kaito never acts with unknown secrets (e.g., Rin's hidden arcade interest) before acquiring knowledge in game.
- Warning → response window → crisis ordering is respected.
- Consistent player care can stall/defeat Kaito; systematic neglect can cause loss.
- All three routes have different Kaito action mixes, dialogue, and aftermath.

---

## 8. Phase P5 — Rumor/reputation network, witnesses and misinformation

### Requirements

Turn the existing villager gossip system into a **propagating information system**. Every rumor has: a source event, subjects, original statement, claim type (`true`, `partial`, `false`, `unknown`), confidence, credibility of source, who heard it, who believes it, and age/expiration. Villagers have a small adjacency/contact network tied to location and schedules.

Suggested fact/rumor shape:

```json
{
  "id": "rumor_arcade_rin_day12",
  "origin": "witnessed_arcade_outing",
  "subjects": ["player", "rin"],
  "claim": "secret_arcade_meetup",
  "truth": "partial",
  "sourceNpc": "villager_id",
  "strength": 55,
  "createdDay": 12,
  "expiresDay": 18
}
```

The player may know a rumor exists without knowing its content or transmission chain. Add a separate event log for known rumor discoveries. **No personal secrets should propagate unless somebody observed, was told, discovered evidence, or a specific scripted source exists.**

### Propagation

- Process each rumor **once per in-game day**; cap hops, duplicates, and overall active rumor count.
- Person A can tell person B if they have plausible contact; credibility and trust affect belief.
- Some rumors may be distorted but bounded: preserve original facts, record transforms, prevent arbitrary nonsense generation.
- A rumor can affect trust/security, future attendance invitations, Kaito's strategy and NPC dialogue; not every rumor should change affection directly.
- Player options: clarify, confess, reveal evidence, apologize, counter falsehood, or remain silent. More aggressive reputation attacks can create their own negative consequences.
- Existing villager friendships can help discover information earlier, but no all-knowing “max reputation solves all” shortcut.

### Scope target

Ship a **minimum vertical slice** of 3 scripted rumors and 6–8 villager contact links, integrated with all three heroines, before expanding to more complex simulation. Avoid implementing a generalized social-media network or procedural natural-language text generator.

### Acceptance tests

- Rumor from eyewitness spreads only through valid reachable links and on appropriate days.
- A character with no plausible information path does not learn the secret.
- A false rumor can be rebutted with correct evidence; a true rumor cannot be erased by spending coins.
- The journal shows what the player knows, not omniscient network state.

---

## 9. Phase P6 — Persistent memories, evidence, scars and reconciliation

### Memories + evidence

- Record meaningful events with stable IDs, day/slot, participants, location, whether player witnessed them, and durable effects. Example: `mira_last_race`, `yuki_manuscript_trust`, `rin_arcade_secret`, `broken_promise_mira_clinic`.
- Existing album/photos, journal, messages, collectibles, and letters become potential evidence in dialogue, where narratively justified. Evidence can confirm or disprove rumors, reveal contradictions, or unlock a confession.
- Do **not** permit a generic screenshot/item to win every argument; evidence must have specific narrative scope.
- Show flashbacks/changed interpretations of earlier memories in later scenes or endings. Retain the original moment and annotate its subsequent consequences.

### Relationship scars

Each scar is a durable event record with `id`, `severity`, `originDay`, `acknowledged`, `repairSteps`, `repairCompleted`, `residualImpact`. Scars affect future access, not merely affection. Examples:

- Mira: after abandoning her on a hard day, she no longer proactively proposes dawn running until trust is rebuilt.
- Yuki: after a manuscript betrayal, she refuses to share writing even if her affection stays positive.
- Rin: after public exposure, she may maintain private warmth but decline public commitment for the rest of the run.

**Reconciliation is not amnesia.** Repair requires multiple acts over days: acknowledgment of harm, an appropriate apology, consistent follow-through, and acceptance of the other character's decision. Some relationships must remain irrecoverable in a given run.

### Breakup / recovery states

Add distinct path types:

1. **Breakup with potential reconciliation:** if betrayal is moderate and both characters remain willing, player can rebuild trust.
2. **Irreversible rejection:** severe violation or repeated neglect closes the romance route, but opens post-breakup story content.
3. **Heroine chooses Kaito:** player can contest facts and seek closure but is not entitled to reverse her decision.
4. **Player chooses to let go:** a healthy but bittersweet arc may be the most emotionally powerful ending.

Add new dialogue nodes rather than treating breakups as immediate softlocks. At least one tailored post-breakup or closure scene per heroine.

### Acceptance tests

- Old injuries persist through unrelated affection boosts.
- Repair steps are finite, ordered, persisted, and respect day limits.
- A lost route still presents coherent follow-up/closure dialogue.
- Endings incorporate at least one remembered event from this playthrough.

---

## 10. Phase P7 — Rework 30-day narrative pacing and endings

Do **not** extend beyond 30 days. Make pacing explicit and manageable.

| Act | Days | Function | Required player-visible beats |
|---|---|---|---|
| I — False Paradise | 1–7 | Meet characters, discover habits, establish stakes | 3 first encounters; Kaito introduced naturally; first small choice with consequences |
| II — Cracks in the Summer | 8–17 | Conflicts of time, rumors, beginnings of rivalry | Festival day 10; at least one meaningful promise; subtle but legible Kaito escalation; day-14 dilemma **only if eligible** |
| III — Breaking Point | 18–25 | Confessions of secrets, loyalty tested, possible breakups | Day-20 beach event reflects actual relationship state; route-dependent crisis or calm; repair/closure opportunities |
| IV — What Remains | 26–30 | Resolve unresolved commitments and consequences | Confession or rejection logic; day-30 fireworks; personalized epilogue based on recorded memories |

### Ending logic

Retain existing endings as compatible baseline, but add and prioritize **at least 3** new ending variations representing:

- **Damaged relationship:** romantically together, but trust remains fragile and the ending acknowledges scars.
- **Bittersweet closure:** a breakup or Kaito choice that the player accepts with dignity, without a revenge fantasy.
- **Self-inflicted loss:** the player recognizes the consequences of repeated broken commitments or lies; avoid generic humiliation copy pasted between routes.

Optional stretch endings: *won against Kaito but alone*, *mutual independence*, *public relationship/private estrangement*. Distinguish winning a rival contest from achieving a healthy romance.

### Event priority and conflict rules

- Milestone events (festival, beach, fireworks) must remain exactly once and should not be preempted permanently by repeating forced events.
- In any slot, at most one immediate forced story scene; others go to deterministic queue or later compatible slot, with expiry and clear rules.
- Repeated `haunt_*` events must respect cooldown and never create an unavoidable daily punishment loop unless the player deliberately chooses a route that does so and there is still sufficient agency.
- Ending selection must have stable tie-breaking rules; never rely on unspecified sorting behavior or object iteration order.

---

## 11. Phase P8 — Stress/energy and competing priorities (SECONDARY)

Implement only after P1–P7 are stable.

- Add `energy: 0..100` and `stress: 0..100`; physical activities, work, social conflicts, lack of sleep affect these values; resting, low-stakes social time and self-care restore them.
- High stress can influence narration, available reply styles, mini-game performance and **risk** of an impulsive response, but never silently select an irreversible dialogue option for the player.
- Energy costs should be tuned around the existing four-slot day; avoid making every useful action too expensive.
- Give the player viable recovery paths, including recovery that requires sacrificing social opportunities. Do not create unwinnable negative feedback loops.
- Add status to phone rather than cluttering the screen with constant bars; expose exact values in debug mode.
- Distinguish stress from relationship trust; personal stress is not an excuse for cruelty without consequence.

**Exit criterion:** If stress materially undermines the pacing or route feasibility, disable this optional system behind config by default until balanced.

---

## 12. UI/UX, feedback, accessibility and localization

### Player-facing interfaces

- **Phone / Relationships**: Keep hearts/stages; add qualitative indicators such as “guarded,” “uneasy,” “distant,” “recovering.” Show **known** promises, key experiences and visibly changed routines. Never reveal hidden Kaito intent by default.
- **Phone / Calendar**: Accepted invitations, location, deadline, time slot, conflict warnings, status. Action to cancel/renegotiate only if allowed by narrative.
- **Phone / Journal**: Append concise, causal records (“I missed Yuki's reading hour”; “Rin heard something about the arcade”), with filters for promises, rumors, story and memories.
- **Known rumors / evidence**: Show what the player personally learned; differentiate fact, suspicion, and allegation.
- **Optional diagnostics**: Debug toggle to show exact attributes, rival phase/influence, rumor propagation, and event arbitration. Off by default; not part of standard player narrative experience.
- **Signals**: Use existing toasts sparingly. Immediate UI cues for accepted/expired commitments; no “+10 trust” overlays in default immersive mode.
- **Localization**: Update English and Vietnamese strings (`strings/ui.json`, `strings/vi.json` where appropriate) for every new menu, notification and player-facing explanation. Preserve all current UI languages and fallback behavior.
- **All renderer modes**: Interactions and visible NPC schedules must behave identically across 2D, 2.5D, 3D and first-person modes. Avoid duplicating gameplay rules in renderers.

### Accessibility and fairness

- Options: readable text speed, skip/recap previously seen dialogue if supported, warning for mutually exclusive commitments, a **post-ending causal recap**. Keep dramatic uncertainty but make interface mechanics understandable.
- No required pixel-perfect reactions or arbitrary reflex checks for major route outcomes. Minigames should provide alternate role-play or stat checks where the existing game supports them.

---

## 13. Data design — avoid hardcoding narrative logic

### Proposed new source data files (only if source structure exists)

```text
data/
  config.json                       # add balance knobs
  relationship_profiles.json        # initial values, recovery, heroine modifiers
  promises.json                     # promise templates, due rules and consequences
  rival_actions.json                # Kaito strategy weights, eligibility, cooldowns
  rumor_templates.json              # grounded claims, witnesses, propagation rules
  villager_network.json             # grounded contact edges
  memories.json                     # durable milestone/scar definitions
  events/rival.json                 # pre-crisis, confrontations, aftermath
  events/promises.json              # offer/attendance/repair scenes
  events/rumors.json                # gossip, refutation, revelation
  dialogue/rival_mira.json          # route-specific narrative
  dialogue/rival_yuki.json
  dialogue/rival_rin.json
  dialogue/reconciliation.json
  endings/consequences.json
```

Adjust exact layout to current loader conventions. `DataStore.loadFiles()` currently recognizes directory names but does not auto-load all arbitrary new directories; register new categories and validate them. If no real source directory exists, extract these data objects and include them in generated `TS_DATA` as equivalent keys.

### Rules for authors

- Use explicit `id`s and stable keys; never key by array index if save data references it.
- Every addition should specify eligibility, event priority, cost, cooldown, conditions, effects, on-complete behavior and localization keys.
- Use `Conditions.check()` and `Effects.run()` for story state; add paths/commands with validators and tests.
- Log causal events in the journal. Avoid spoilers: only reveal what the player has observed.
- Provide at least one happy, one tragic, and one bittersweet route demonstration per heroine in tests, without requiring all possible combinations to be scripted.

---

## 14. Save migration and state invariants (CRITICAL)

### Requirements

1. Bump save schema to v2. Implement `migrateSave(payload)` with a well-defined sequence `v1 -> v2` and future extensibility.
2. Preserve existing v1 `playerName`, `day`, `slot`, `money`, `stats`, `affection`, `flags`, `inventory`, `journal`, `seen`, `eventLog`, schedules/knowledge, location, collected items, photos, and RNG state.
3. Derive new relationship statuses conservatively from existing `met_*`, `romance_*`, `committed`, `lost_*`, and event records. **Do not assume migrated 70 affection means a mutually committed relationship.** Do not reset affection to zero in existing saves.
4. For old saves with already-triggered `near_*`, `rival_*`, or `lost_*`, preserve the narrative event history without retroactively executing new first-time punishments. Mark old rivalry events as legacy reconciled when appropriate.
5. Normalize missing/malformed nested fields, clamp values, reject invalid IDs, and avoid crashes on corrupted slots. Display a recoverable error rather than deleting the user's save.
6. Perform serialization round-trip tests for mid-day, mid-crisis, before/after day transition, and ending states.
7. Preserve manual slots 1–3 plus autosave. Verify autosave cannot create a second day tick or duplicate a forced event on reload.

### Required invariants

- Numeric relationship values finite integers `[0,100]`.
- A promise can resolve once only; each rumor delivery `(rumorId, receiverId)` is idempotent unless a *new revision* is explicitly introduced.
- One rival action ID cannot run twice in the same day.
- A `lost` heroine cannot become `dating` without an explicit valid reconciliation transition.
- `committed` and `romance_*` legacy flags reflect canonical state; mutually exclusive full-commitment endings cannot coexist.
- The final day always resolves to one deterministic ending; ending rendering never requires a non-existent background or dialogue ID.

---

## 15. Testing and simulation matrix (MUST AUTOMATE)

### Unit / headless tests

| ID | Scenario | Expected result |
|---|---|---|
| T01 | New game default | `affection` starts at configured baseline, relationships `unmet`, no rival pressure on strangers |
| T02 | First meeting with Mira | correct met flag, introduction event, reasonable affection, meaningful contact recorded |
| T03 | No interaction with un-met Yuki/Rin for seven days | no punitive rivalry/loss event for either |
| T04 | Meet Mira, then repeatedly break important commitments | trust/security fall, resentment rises, warning and possible loss after permitted escalation |
| T05 | Mira high affection but very low trust | affection alone does not ensure successful confession or crisis resolution |
| T06 | Follow-up apology + three days of reliable behavior | trust improves gradually, lasting scar remains unless designated repair complete |
| T07 | Promise accepted / canceled early / missed / fulfilled | four distinct outcomes; exactly one terminal result per promise |
| T08 | Same-day conflicting invitations | UI warns; only actually attended commitment succeeds |
| T09 | Rival actions with fixed seed, reloaded midway | same action sequence, event IDs, and relationship deltas |
| T10 | Kaito doesn't know Rin arcade secret | cannot use secret-dependent rival action until legitimately learned |
| T11 | Rumor via linked witnesses | only plausible recipients learn it, with confidence recorded |
| T12 | False rumor rebutted using valid evidence | credibility/trust effects update; history remains |
| T13 | 2D/3D mode switching | shared playthrough state unchanged |
| T14 | Legacy v1 save load | full progression preserved, new fields migrated, no duplicate crisis |
| T15 | Manual and autosave | no duplicate penalties or events on reload |
| T16 | Festival / beach / fireworks | occur once each on intended day/window, even after crises |
| T17 | Eligible day-14 dilemma | only occurs after both relevant heroines have actually been met and developed attachment |
| T18 | Three routes, three outcomes each | healthy romance, tragedy, bittersweet closure reachable via deterministic action scripts |
| T19 | Event/schema validation | no undefined targets, unknown effect commands, invalid condition paths, dead-end minigame next targets |
| T20 | 30-day full-run stress | no unhandled exceptions, softlock, negative money, NaN, stuck dialogue or endless forced-event chain |

### Balancing simulations

Build a seeded batch runner (e.g., 100–500 seeds, adjustable) with these reproducible policies:

1. `single_route_careful`: follows one heroine, keeps accepted promises, spends some time on work/self-care.
2. `single_route_neglectful`: bonds initially, then repeatedly no-shows and ignores warning signs.
3. `multi_route_overcommitted`: accepts overlapping plans and hides interactions.
4. `honest_but_poor`: little money, careful truth-telling, uses free activities.
5. `wealthy_gift_spammer`: many gifts but little genuine interaction.
6. `kaito_confrontational`: repeatedly picks jealous or aggressive confrontations.
7. `closure_oriented`: after a breakup chooses honest closure rather than escalating rivalry.

Collect: endings by policy, successful meeting/event rates, broken-promise count, Kaito action distribution, average trust/security/resentment curves, forced-event counts, missed day milestones, time/money usage, route softlocks, per-seed reproducibility.

### Starter tuning goals (guidelines, NOT forced outcome percentages)

- A careful single-route run should have a **plausible, consistently achievable** good ending without grinding perfect stats.
- A repeatedly neglectful run should face meaningful loss risk even with initially high affection.
- Spamming gifts should not substitute for presence or rebuild serious broken trust.
- At least one challenge-heavy and one calm/empathetic playstyle should remain viable on different routes.
- All 30-day milestone events and at least one valid ending must remain reachable in every non-corrupt run.
- No ending should be triggered by an unobservable rival score crossing a threshold without preceding story evidence.

Store actual sim output (counts, seeds, chosen tuning changes) in `docs/BALANCE.md`. Avoid fabricating success metrics.

---

## 16. Delivery phases and review gates

**Gate A (P0–P1):** Baseline tests, starting-state fix, eligible rival pipeline, deterministic tick, milestones preserved, save migration started. Deliver a playable build.

**Gate B (P2–P3):** Relationship psychology + promises fully usable in the UI; 2 testable promise/psychology narratives per heroine; migrations/test coverage. Deliver updated build.

**Gate C (P4):** Kaito action planner with heroine-specific behavior, visible escalation, counterplay, fair outcomes; no early unwarned catastrophe. Deliver updated build + simulations.

**Gate D (P5–P6):** Rumors, witnesses, memories, scars and at least 1 reconciliation/closure vertical slice per heroine. Deliver updated build + complete save roundtrip tests.

**Gate E (P7–P8/UX):** Revised 30-day pacing; ending variants; localized UI; optional stress only if stable; broad simulated playthrough tests; final polished build.

At each gate, report:

```text
Implemented:
Files changed:
Behavior intentionally changed:
Automated tests passed/failed:
Manual browser smoke test:
Known defects/next risks:
Playable output path:
```

Do not say “complete” unless the executable code and relevant tests are delivered.

---

## 17. Final agent deliverables / definition of done

Deliver **all** of the following:

1. Updated source files or a clean extracted source tree, plus **one self-contained HTML build** that loads and plays without a server or network access.
2. Automated Node tests, a command to run them, and a browser smoke-test checklist. If test infrastructure is absent, create a minimal one.
3. `docs/ARCHITECTURE.md`: canonical state, services, event order, interaction between Conditions, Effects, Flow, EventManager, SaveManager.
4. `docs/DATA_SCHEMA.md`: every new JSON data type, conditions paths, effects commands, validation rules and examples.
5. `docs/BALANCE.md`: chosen parameters, rationales, run scripts, actual simulation outcomes, tuning risks.
6. `docs/MIGRATION.md`: v1→v2 save behavior, backward compatibility guarantees and remaining caveats.
7. `CHANGELOG.md`: fixes, additions, backwards-incompatible behavior, known limitations.
8. A concise route-content checklist demonstrating 3 heroines × healthy / damaged / lost-or-closure branches (routes may share core infrastructure, not identical character dialogue).
9. No broken existing minigames, no missing event/ending references, no uncaught errors at startup, no event softlocks; manual smoke tests across 2D/2.5D/3D/first-person.

### Explicitly out of scope until the above is stable

- Replacing the renderer or changing the whole game engine.
- Adding new romanceable characters or maps.
- Live AI/LLM-generated dialogue or server APIs.
- Online multiplayer or cloud saves.
- New art/audio pipelines or asset acquisition.
- Real-time social media simulation / dozens of new NPCs.
- Sexual/explicit content.

---

## 18. Immediate first tasks — start here

1. Open the supplied HTML/source and locate `GameState.newGame`, `stepSlot`, `Flow.startEvent/startTalk/startOuting/_advance`, `EventManager.available/first/markRun`, `SaveManager`, `Conditions`, `Effects`, and `events/group.json`.
2. Set up tests and confirm the existing day-4/70-affection behavior by reproducible simulation; record evidence, not assumptions.
3. Fix new-game affection baseline and rival eligibility; remove blanket `pull` tick from `GameState.stepSlot` and replace it with a deterministic `WorldTick` + `RivalManager` skeleton.
4. Add v2 migration so old saves remain playable and retain affection.
5. Implement one vertical slice with Mira: meaningful contact → accepted promise → miss/fulfill → psychological consequences → Kaito notices (only with credible info) → warning → counterplay → stable outcome.
6. Once the slice passes tests, generalize through JSON profiles to Yuki and Rin; continue through the remaining phases.

**Do not stop after drafting architecture. Start editing and testing the game.**
