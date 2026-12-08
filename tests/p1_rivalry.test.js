// tests/p1_rivalry.test.js
const assert = require('assert');
const { createHarness } = require('./harness');
const { validateData } = require('./validator');

console.log("=== RUNNING PHASE P1 RIVALRY & BALANCE REGRESSION TESTS ===");

// 1. Data validation check
console.log("Test 1: Validating updated config and events...");
const valResult = validateData();
assert.strictEqual(valResult.valid, true, "Data must remain valid");
assert.strictEqual(valResult.errors.length, 0);
console.log("  -> PASS: Data validation clean.");

// 2. New game starting affection & status
console.log("Test 2: Verifying new game baseline affection & dormant rivalry...");
const h1 = createHarness({ quiet: true });
const gs1 = h1.startNewGame('Aoi');
const cfg = h1.TS.Data.config;

assert.strictEqual(gs1.version, 2, "GameState version should be 2");
assert.strictEqual(gs1.affection.mira, cfg.initialAffection || 0, "Mira starting affection should be 0");
assert.strictEqual(gs1.affection.yuki, cfg.initialAffection || 0, "Yuki starting affection should be 0");
assert.strictEqual(gs1.affection.rin, cfg.initialAffection || 0, "Rin starting affection should be 0");

assert.strictEqual(gs1.relationship.mira.status, 'unmet');
assert.strictEqual(gs1.rival.mira.phase, 'dormant');
assert.strictEqual(gs1.rival.yuki.phase, 'dormant');
assert.strictEqual(gs1.rival.rin.phase, 'dormant');
console.log("  -> PASS: New game starts at 0 affection with dormant rivalry for all heroines.");

// 3. Un-met heroine protection across 7 full days
console.log("Test 3: Un-met heroines must not enter rival escalation for 7 days...");
for (let i = 0; i < 7 * 4; i++) {
    h1.advanceSlot();
}
assert.ok(gs1.day >= 7, "Should be at or past Day 7");
assert.strictEqual(gs1.rival.mira.phase, 'dormant');
assert.strictEqual(gs1.rival.yuki.phase, 'dormant');
assert.strictEqual(gs1.rival.rin.phase, 'dormant');
assert.strictEqual(gs1.flag('near_mira'), false);
assert.strictEqual(gs1.flag('rival_mira'), false);
assert.strictEqual(gs1.flag('lost_mira'), false);
console.log("  -> PASS: Un-met heroines remained strictly dormant with 0 rival pressure after 7 days.");

// 4. Day 14 dilemma un-met protection
console.log("Test 4: Day 14 dilemma must NOT trigger for un-met heroines...");
gs1.day = 14;
gs1.slot = 2; // evening
const dilemmaCheck = h1.TS.Conditions.checkAll 
    ? h1.TS.Conditions.checkAll(['day >= 14', 'slot == evening', 'flag.met_mira', 'flag.met_yuki', 'aff.mira >= 30', 'aff.yuki >= 30'])
    : h1.TS.Conditions.check(['day >= 14', 'slot == evening', 'flag.met_mira', 'flag.met_yuki', 'aff.mira >= 30', 'aff.yuki >= 30']);
assert.strictEqual(dilemmaCheck, false, "Dilemma must not pass when heroines are not met");
console.log("  -> PASS: Day 14 dilemma correctly blocked for un-met heroines.");

// 5. First meeting, attachment formation & controlled escalation
console.log("Test 5: Meeting a heroine, attachment formation, and paced escalation with warning...");
const h2 = createHarness({ quiet: true });
const gs2 = h2.startNewGame('Ren');

// Meet Mira on Day 1
gs2.setFlag('met_mira', true);
h2.TS.Affection.add('mira', 12, { kind: 'first_meet' });
h2.TS.Flow.recordMeaningfulContact('mira', 'meet', 1, 0);

assert.strictEqual(h2.TS.RivalManager.isEligible('mira'), true, "Mira is eligible after meeting and reaching attachment threshold");
assert.strictEqual(h2.TS.RivalManager.isEligible('yuki'), false, "Yuki remains ineligible");

// Advance to Day 2 (Day tick triggers)
for (let s = 1; s < 4; s++) h2.advanceSlot();
h2.advanceSlot(); // Into Day 2
assert.strictEqual(gs2.day, 2);
assert.strictEqual(gs2.rival.mira.phase, 'observing', "Mira enters observing after meeting and attachment");

// Advance with neglect for 3 days to test escalation to courting
for (let i = 0; i < 3 * 4; i++) h2.advanceSlot();
assert.strictEqual(gs2.day, 5);
assert.ok(gs2.rival.mira.phase === 'courting' || gs2.rival.mira.phase === 'observing', "Mira advances in rivalry without instant loss");
assert.strictEqual(gs2.flag('lost_mira'), false, "Mira is NOT lost on Day 4 or 5");

// Continue neglect until warning is issued
let warned = false;
for (let i = 0; i < 5 * 4; i++) {
    h2.advanceSlot();
    if (gs2.rival.mira.warningCount > 0) {
        warned = true;
        break;
    }
}
assert.strictEqual(warned, true, "A diegetic warning must be issued before fracture");
assert.strictEqual(gs2.rival.mira.phase, 'threatening', "Phase becomes threatening when warning is given");
assert.strictEqual(gs2.flag('lost_mira'), false, "Mira cannot be instantly lost at the moment of warning");
console.log("  -> PASS: Rivalry progressed to warning phase without premature loss.");

// 6. Player counterplay de-escalation test
console.log("Test 6: Player counterplay in threatening phase relieves pressure...");
const initialInfluence = gs2.rival.mira.influence;
h2.TS.Flow.recordMeaningfulContact('mira', 'outing', gs2.day, gs2.slot);
assert.ok(gs2.rival.mira.influence < initialInfluence, "Influence must decrease after meaningful contact");
console.log(`  -> PASS: Kaito influence dropped from ${initialInfluence} to ${gs2.rival.mira.influence} after player outing.`);

// 7. Milestone events priority check
console.log("Test 7: Unskippable milestones (festival day 10, beach day 20, fireworks day 30)...");
const festival = h2.TS.Data.eventsById['group_festival'];
const beach = h2.TS.Data.eventsById['group_beach'];
const fireworks = h2.TS.Data.eventsById['group_fireworks'];
assert.strictEqual(festival.priority, 100, "group_festival priority must be 100");
assert.strictEqual(beach.priority, 100, "group_beach priority must be 100");
assert.strictEqual(fireworks.priority, 100, "group_fireworks priority must be 100");

const ntrMira = h2.TS.Data.eventsById['ntr_mira'];
const guardMira = h2.TS.Data.eventsById['guard_mira'];
assert.ok(festival.priority > ntrMira.priority, "Milestone priority must exceed crisis events");
assert.ok(festival.priority > guardMira.priority, "Milestone priority must exceed guard events");
console.log("  -> PASS: Milestone events guaranteed highest priority (100) over crisis events.");

// 8. Legacy save migration v1 -> v2
console.log("Test 8: Schema migration v1 -> v2 preserving existing affection...");
const legacyV1Save = {
    version: 1,
    playerName: 'OldSaveHero',
    day: 6,
    slot: 2,
    money: 150,
    affection: { mira: 70, yuki: 50, rin: 20 },
    flags: { met_mira: true, met_yuki: true, near_mira: true, pullcut_mira: 0 }
};

const migrated = h2.TS.Save.migrateSave(legacyV1Save);
assert.strictEqual(migrated.version, 2, "Migrated save version should be 2");
assert.strictEqual(migrated.affection.mira, 70, "Existing affection must be preserved, not reset");
assert.strictEqual(migrated.affection.yuki, 50, "Existing affection must be preserved, not reset");
assert.strictEqual(migrated.affection.rin, 20, "Existing affection must be preserved, not reset");
assert.strictEqual(migrated.relationship.mira.status, 'close', "Derived status for near_mira");
assert.strictEqual(migrated.relationship.yuki.status, 'acquaintance', "Derived status for met_yuki");
assert.strictEqual(migrated.relationship.rin.status, 'unmet', "Derived status for unmet rin");
assert.strictEqual(migrated.rival.mira.phase, 'courting', "Derived rival phase for near_mira");
console.log("  -> PASS: v1 -> v2 migration correctly preserves affection and reconstructs structured relationships.");

console.log("\n>>> ALL PHASE P1 RIVALRY & BALANCE TESTS PASSED! <<<\n");
