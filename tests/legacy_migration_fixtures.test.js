// tests/legacy_migration_fixtures.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createHarness } = require('./harness');

console.log("=== RUNNING LEGACY SAVE MIGRATION FIXTURES & INTERVAL TESTS ===");

const fixturesPath = path.resolve(__dirname, 'fixtures/legacy_saves.json');
const fixtures = JSON.parse(fs.readFileSync(fixturesPath, 'utf8'));

// ----------------------------------------------------------------------------
// 1. Fixture Tests: All Legacy Flag Combinations
// ----------------------------------------------------------------------------
console.log("Test 1: Testing all legacy flag combinations from fixtures...");

// 1A. v1_default_newgame: 70 affection but unmet
console.log("  1A: v1_default_newgame...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_default_newgame));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    assert.strictEqual(migrated.version, 2);
    // Affection preserved (do not zero old progress)
    assert.strictEqual(h.TS.GameState.affection.mira, 70);
    assert.strictEqual(h.TS.GameState.affection.yuki, 70);
    assert.strictEqual(h.TS.GameState.affection.rin, 70);

    // Relationships must be unmet (do not treat 70 affection as dating!)
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'unmet');
    assert.strictEqual(h.TS.RelationshipManager.get('yuki').status, 'unmet');
    assert.strictEqual(h.TS.RelationshipManager.get('rin').status, 'unmet');

    // Rivalry must be dormant
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'dormant');
    assert.strictEqual(h.TS.RivalManager.get('yuki').phase, 'dormant');
    assert.strictEqual(h.TS.RivalManager.get('rin').phase, 'dormant');
}

// 1B. v1_met_only: Met flag set
console.log("  1B: v1_met_only...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_met_only));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'acquaintance');
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'dormant');
    assert.strictEqual(h.TS.RelationshipManager.get('yuki').status, 'unmet');
}

// 1C. v1_kaito_near: near_mira active
console.log("  1C: v1_kaito_near...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_kaito_near));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'close');
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'courting');
    assert.strictEqual(h.TS.GameState.flag('near_mira'), true);
    assert.strictEqual(h.TS.GameState.flag('rival_mira'), false);
}

// 1D. v1_kaito_rival: rival_mira active
console.log("  1D: v1_kaito_rival...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_kaito_rival));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'strained');
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'threatening');
    assert.strictEqual(h.TS.GameState.flag('near_mira'), true);
    assert.strictEqual(h.TS.GameState.flag('rival_mira'), true);
}

// 1E. v1_lost_heroine: lost_mira active
console.log("  1E: v1_lost_heroine...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_lost_heroine));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'lost');
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'won');
    assert.strictEqual(h.TS.GameState.flag('lost_mira'), true);

    // Invariant: lost heroine cannot transition to dating without reconciliation
    h.TS.RelationshipManager.transition('mira', 'dating');
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'lost');
}

// 1F. v1_lost_with_aftermath: event history preserved
console.log("  1F: v1_lost_with_aftermath...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_lost_with_aftermath));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'lost');
    assert.strictEqual(h.TS.GameState.flag('after_mira'), true);
    assert.strictEqual(h.TS.GameState.flag('haunt_mira'), true);
}

// 1G. v1_romance_committed: romance_mira + committed
console.log("  1G: v1_romance_committed...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_romance_committed));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'dating');
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'withdrawn');
    assert.strictEqual(h.TS.GameState.flag('romance_mira'), true);
    assert.strictEqual(h.TS.GameState.flag('committed'), true);
    assert.strictEqual(h.TS.GameState.flag('near_mira'), false);
    assert.strictEqual(h.TS.GameState.flag('rival_mira'), false);
}

// 1H. v1_romance_uncommitted: romance_mira without global committed
console.log("  1H: v1_romance_uncommitted...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_romance_uncommitted));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'close');
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'courting');
}

// 1I. v1_conflicting_lost_and_romance: Contradictory flags resolution
console.log("  1I: v1_conflicting_lost_and_romance...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_conflicting_lost_and_romance));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    // Lost must take precedence over naive romance flag
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'lost');
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'won');
    assert.strictEqual(h.TS.GameState.flag('lost_mira'), true);
    assert.strictEqual(h.TS.GameState.flag('romance_mira'), false, "Contradictory romance flag must be stripped");
}

// 1J. v1_multi_heroine_asymmetric: Different states across heroines
console.log("  1J: v1_multi_heroine_asymmetric...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_multi_heroine_asymmetric));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    // Mira: dating
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'dating');
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'withdrawn');

    // Yuki: strained
    assert.strictEqual(h.TS.RelationshipManager.get('yuki').status, 'strained');
    assert.strictEqual(h.TS.RivalManager.get('yuki').phase, 'threatening');

    // Rin: unmet
    assert.strictEqual(h.TS.RelationshipManager.get('rin').status, 'unmet');
    assert.strictEqual(h.TS.RivalManager.get('rin').phase, 'dormant');
}

// 1K. v1_corrupted_partial: Recovery of corrupted/malformed values
console.log("  1K: v1_corrupted_partial...");
{
    const h = createHarness({ quiet: true });
    const raw = JSON.parse(JSON.stringify(fixtures.v1_corrupted_partial));
    const migrated = h.TS.Save.migrateSave(raw);
    h.TS.GameState.deserialize(migrated);

    assert.strictEqual(migrated.day >= 1, true);
    assert.strictEqual(migrated.slot >= 0 && migrated.slot <= 3, true);
    assert.strictEqual(migrated.money >= 0, true);
    assert.strictEqual(migrated.stats.charm, 0); // clamped from -3 to 0
    assert.strictEqual(migrated.stats.intellect, 10); // clamped from 45 to cap 10
    assert.strictEqual(migrated.stats.fitness, 0); // sanitized from NaN to 0
    assert.notStrictEqual(migrated.flags, null);
    assert.notStrictEqual(migrated.inventory, null);
}
console.log("  -> PASS: All 11 legacy flag fixtures successfully migrated and validated.");

// ----------------------------------------------------------------------------
// 2. Warning / Counterplay Interval Verification
// ----------------------------------------------------------------------------
console.log("Test 2: Warning / counterplay interval verification...");
{
    const h = createHarness({ quiet: true });
    const TS = h.TS;
    TS.GameState.newGame('Alex', 123);

    const cfg = TS.Data.config;
    assert.strictEqual(cfg.rivalryWarningIntervalDays, 2);
    assert.strictEqual(cfg.rivalryCounterplayWindowDays, 2);

    TS.GameState.setFlag('met_mira', true);
    TS.GameState.affection.mira = 30;

    // Day 1: observing
    TS.WorldTick.onNewDay(1);
    const r = TS.RivalManager.get('mira');
    assert.strictEqual(r.phase, 'observing');

    // Escalates to courting on Day 3
    r.influence = 30;
    r.daysInPhase = 2;
    TS.WorldTick.onNewDay(2);
    assert.strictEqual(r.phase, 'courting');

    // Courting -> Warning issued on Day 3 when influence >= 50 and daysInPhase >= warningInterval (2)
    r.influence = 55;
    r.daysInPhase = 2;
    TS.WorldTick.onNewDay(3);
    assert.strictEqual(r.phase, 'threatening');
    assert.strictEqual(r.warningDay, 3);
    assert.strictEqual(r.warningCount, 1);

    // Check interval API
    const intervalDay3 = TS.RivalManager.getCounterplayInterval('mira');
    assert.strictEqual(intervalDay3.warningDay, 3);
    assert.strictEqual(intervalDay3.windowDays, 2);
    assert.strictEqual(intervalDay3.daysRemaining, 2);
    assert.strictEqual(intervalDay3.inCounterplayWindow, true);
    assert.strictEqual(intervalDay3.canFracture, false);

    // Advance 1 day (Day 4) with neglect: still in counterplay window!
    r.influence = 80;
    TS.GameState.day = 4;
    TS.WorldTick.onNewDay(4);
    assert.strictEqual(r.phase, 'threatening', "Threatening cannot fracture while counterplay window remains open");

    const intervalDay4 = TS.RivalManager.getCounterplayInterval('mira');
    assert.strictEqual(intervalDay4.daysRemaining, 1);
    assert.strictEqual(intervalDay4.inCounterplayWindow, true);
    assert.strictEqual(intervalDay4.canFracture, false);

    // Advance to Day 5: 2 full days elapsed since warning (Day 3 -> Day 5)
    TS.GameState.day = 5;
    TS.WorldTick.onNewDay(5);
    const intervalDay5 = TS.RivalManager.getCounterplayInterval('mira');
    assert.strictEqual(intervalDay5.daysRemaining, 0);
    assert.strictEqual(intervalDay5.canFracture, true);
    assert.strictEqual(r.phase, 'fractured', "Fractures only after 2-day response window elapses");
}
console.log("  -> PASS: Warning/counterplay interval is strictly enforced and verified.");

console.log("\n>>> ALL LEGACY MIGRATION FIXTURES & INTERVAL TESTS PASSED (100%) <<<\n");
