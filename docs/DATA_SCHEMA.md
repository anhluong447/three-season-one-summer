# Three Seasons: One Summer — Data Schema Reference

## 1. Relationship Profiles (`data/relationship_profiles.json`)
```json
{
  "<heroine>": {
    "name": "Mira",
    "defaults": {
      "trust": 50,
      "security": 50,
      "resentment": 0,
      "status": "unmet"
    },
    "traits": {
      "courageBonus": 1.2,
      "pityPenalty": 1.5,
      "neglectSensitivity": 1.3
    },
    "descriptions": {
      "guarded": "Description when trust <= 30",
      "insecure": "Description when security <= 30",
      "resentful": "Description when resentment >= 60",
      "warm": "Description during normal healthy rapport",
      "deepTrust": "Description when trust >= 80 and security >= 75"
    }
  }
}
```

## 2. Promises (`data/promises.json`)
```json
{
  "<promise_id>": {
    "id": "promise_mira_clinic_01",
    "owner": "mira",
    "title": "Ở bên Mira sau buổi khám đầu gối",
    "desc": "Mô tả chi tiết lời hẹn...",
    "dueDay": 12,
    "slots": ["evening"],
    "place": "beach",
    "importance": "high",
    "effectsOnComplete": ["rel mira trust 8", "rel mira security 10", "aff mira 6"],
    "effectsOnMiss": ["rel mira trust -15", "rel mira resentment 15", "scar mira clinic_abandonment"],
    "effectsOnCancel": ["rel mira trust -4", "rel mira security -3"]
  }
}
```

## 3. Condition DSL Paths
- `rel.<heroine>.<trust|security|resentment> <op> <value>`: Numeric evaluation `[0, 100]`.
- `rel.<heroine>.status == <status>`: Status check (`unmet`, `acquaintance`, `close`, `dating`, `strained`, `broken`, `reconciling`, `reconciled`, `tentative`, `closure`, `lost`).
- `rel.<heroine>.has_scar.<scarId>`: Evaluates to true if the active scar exists.
- `promise.<promiseId>.status == <status>`: Status check (`none`, `offered`, `accepted`, `completed`, `missed`, `canceled`).
- `promise.has_conflict`: Evaluates to true if any accepted commitment has a scheduling conflict.
- `rival.<heroine>.<phase|influence|interest>`: Checks Kaito's rivalry phase or score.
- `rumor.<rumorId>.<active|heard_by|believed_by|known_by_player>`: Checks rumor diffusion status.
- `memory.<memoryId>`: Checks if a milestone memory has been recorded.
- `scar.<heroine>.<scarId>.<has|repaired|step>`: Checks emotional scar reparation lifecycle.

## 4. Effect Commands
- `rel <heroine> <trust|security|resentment> <delta>`: Applies clamped delta with diminishing returns.
- `relstate <heroine> <status>`: Transitions relationship status with invariant checks.
- `scar <heroine> <scarId> [severity]`: Imprints a permanent emotional scar.
- `promise <promiseId> <offer|accept|decline|complete|cancel>`: Controls promise lifecycle.
- `rival <heroine> <influence|phase|intel> <value>`: Modifies Kaito's influence, phase, or intel.
- `rumor <spawn|debunk|learn> <id> [evidence]`: Controls rumor network propagation and resolution.
- `memory record <memoryId>`: Logs a durable milestone memory.
- `repair <heroine> <scarId> [step]`: Advances multi-step scar reconciliation.
