# Three Seasons: One Summer — Save Migration Specification

## 1. Schema Version 1 -> Version 2

### Background
Legacy saves (v1) stored basic flat state: `playerName`, `day`, `slot`, `money`, `stats`, `affection`, `flags`, `inventory`, `journal`, etc.
Version 2 introduces structured data models:
- `relationship`: per-heroine metrics (`trust`, `security`, `resentment`, `status`, `scars`, `neglectDays`).
- `rival`: per-heroine autonomous rival records (`phase`, `interest`, `influence`, `intel`, `warningCount`, `warningDay`).
- `promises`: active and historic commitments (`byId`, `history`).
- `rumors`: active rumors and knowledge graph (`byId`, `knownTo`, `history`).
- `memories`: persistent witnessed events and evidence (`byId`, `witnessed`, `evidence`).
- `meaningfulContact`: contact records per heroine.

### Migration Logic (`SaveManager.migrateSave(state)`)
When loading a save with `version < 2` or undefined:
1. Preserve existing `affection` numbers exactly as saved (e.g. legacy 70 remains 70).
2. Sanitize null or corrupted structures: initialize `inventory: {}` and `journal: []` if missing.
3. Derive canonical `relationship[h].status` and `rival[h].phase`:
   - If `flag.lost_h` is true -> `status = 'lost'`, `rival[h].phase = 'won'`, clear contradictory `flag.romance_h`.
   - Else if `flag.committed` and `flag.romance_h` -> `status = 'dating'`, `rival[h].phase = 'withdrawn'`.
   - Else if `flag.rival_h` -> `status = 'strained'`, `rival[h].phase = 'threatening'`.
   - Else if `flag.near_h` -> `status = 'close'`, `rival[h].phase = 'courting'`.
   - Else if `flag.met_h` -> `status = 'acquaintance'`, `rival[h].phase = 'dormant'`.
   - Else -> `status = 'unmet'`, `rival[h].phase = 'dormant'`.
4. Initialize missing sub-systems (`promises`, `rumors`, `memories`, `meaningfulContact`) with empty collections.
5. Set `version = 2`.
6. Ensure no retroactive first-time punishment or duplicate crisis is executed upon loading.

---

## 2. Legacy Save Fixtures (`tests/fixtures/legacy_saves.json`)

To ensure backward compatibility across all historical edge cases, 11 dedicated test fixtures are maintained and verified in `tests/legacy_migration_fixtures.test.js`:

| Fixture Key | Scenario Description | Expected Migration Outcome |
| :--- | :--- | :--- |
| `v1_default_newgame` | Legacy fresh save with un-met heroines having default 70 affection. | Affection 70 preserved; `status = 'unmet'`; `rival.phase = 'dormant'`. Prevents un-met heroines from being treated as dating partners. |
| `v1_met_only` | Player has met Mira (`flag.met_mira = true`), no rival pressure. | `status = 'acquaintance'`; `rival.phase = 'dormant'`. |
| `v1_kaito_near` | Early rival progression (`flag.near_mira = true`). | `status = 'close'`; `rival.phase = 'courting'`; `flags.rival_mira = false`. |
| `v1_kaito_rival` | Escalated rival warning (`flag.rival_mira = true`). | `status = 'strained'`; `rival.phase = 'threatening'`; warning interval active. |
| `v1_lost_heroine` | Irreversible legacy loss (`flag.lost_mira = true`). | `status = 'lost'`; `rival.phase = 'won'`; romance flags wiped. Invariant prevents transitioning to `dating` without explicit reconciliation. |
| `v1_lost_with_aftermath` | Loss with event history (`crisis_lost_mira`, `aftermath_lost_mira`). | Loss maintained; historical event IDs preserved to avoid re-triggering crisis scenes. |
| `v1_romance_committed` | True romance route (`flag.romance_yuki = true`, `flag.committed = true`). | `status = 'dating'`; `rival.phase = 'withdrawn'`. Rival ceases interference. |
| `v1_romance_uncommitted` | Romance flag without commitment (`flag.romance_yuki = true`, `flag.committed = false`). | `status = 'close'`; `rival.phase = 'courting'`. Retains courting status until player commits. |
| `v1_conflicting_lost_and_romance` | Corrupted save with both `flag.lost_mira = true` and `flag.romance_mira = true`. | Conflict resolution gives strict priority to loss: `status = 'lost'`; `flags.romance_mira` stripped. |
| `v1_multi_heroine_asymmetric` | Multi-heroine mixed state (Mira lost, Yuki dating, Rin met). | Each heroine correctly initialized independently according to her specific flags without state leakage. |
| `v1_corrupted_partial` | Missing inventory, null journal, and omitted sub-fields. | Gracefully repaired with valid default objects and arrays; zero exceptions thrown. |

---

## 3. Warning & Counterplay Interval Specification

### Design Intent
In accordance with psychological romance principles, Kaito's escalation is never instant or arbitrary. The player must always receive unambiguous diegetic warning and a fair window of opportunity to counterplay before a relationship fractures.

### Configuration Constants (`data/config.json`)
```json
{
  "rivalryWarningIntervalDays": 2,
  "rivalryCounterplayWindowDays": 2
}
```

### State Tracking & API (`RivalManager.js`)
When a heroine's rivalry escalates to `threatening`:
1. `r.warningDay` is recorded with the current game day (e.g., `day 3`).
2. A diegetic warning event (`event.rival_warning_<heroine>`) is pushed or triggered.
3. `RivalManager.getCounterplayInterval(heroineId)` exposes the interval state:
   ```javascript
   {
     heroineId: 'mira',
     warningDay: 3,
     counterplayWindow: 2,
     currentDay: 4,
     daysRemaining: 1,
     canFracture: false
   }
   ```
4. **Fracture Invariant**:
   `canFracture` evaluates to `true` if and only if:
   - `r.phase === 'threatening'`
   - `r.daysInPhase >= counterplayWindow` (default: 2 days)
   - `(currentDay - r.warningDay) >= counterplayWindow` (default: 2 days)
   If the player performs counterplay (spending time with the heroine, clearing doubts, addressing rumors) before `daysRemaining === 0`, Kaito's influence is reduced and the relationship de-escalates to `courting`, averting fracture.
