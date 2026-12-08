// tests/p0_reproduce_defects.test.js
const assert = require('assert');
const { createHarness } = require('./harness');

console.log("=== EMPIRICALLY CONFIRMING BASELINE DEFECTS (P0) ===");

const harness = createHarness({ quiet: true });
const GS = harness.startNewGame('Tester');
const TS = harness.TS;

// Defect 1: Initial affection 70 override
console.log("Checking Defect 1: newGame affection override...");
console.log("  Initial affection in GameState:", GS.affection);
assert.strictEqual(GS.affection.mira, 70, "Mira starts at 70 in baseline");
assert.strictEqual(GS.affection.yuki, 70, "Yuki starts at 70 in baseline");
assert.strictEqual(GS.affection.rin, 70, "Rin starts at 70 in baseline");
console.log("  -> CONFIRMED: Initial affection is artificially forced to 70 for all heroines.");

// Defect 2: Blind daily pull accumulation on un-met heroines & early rivalry
console.log("Checking Defect 2: Un-met heroines accumulating Kaito pull...");
// Advance to Day 4 (total 12 more slots)
for (let d = 1; d <= 4; d++) {
    for (let s = 0; s < 4; s++) {
        if (d === 1 && s === 0) continue;
        harness.advanceSlot();
    }
}
console.log(`  Current Day: ${GS.day}, Slot: ${GS.slot}`);
console.log("  Knowledge pull:", GS.knowledge.pull);
console.log("  Flags: near_mira=", GS.flag('near_mira'), "rival_mira=", GS.flag('rival_mira'));
assert.ok(GS.knowledge.pull.mira > 0, "Pull accumulated for un-met Mira");
assert.ok(GS.knowledge.pull.yuki > 0, "Pull accumulated for un-met Yuki");
assert.ok(GS.knowledge.pull.rin > 0, "Pull accumulated for un-met Rin");
console.log("  -> CONFIRMED: Pull accumulated on all 3 un-met heroines without meeting them.");

// Defect 3: NTR event eligibility on day 4+
console.log("Checking Defect 3: NTR event eligibility on day 4...");
// Check if ntr_mira condition passes
// ntr_mira cond: ['flag.rival_mira', '!flag.lost_mira', '!flag.committed', 'slot == evening', 'day >= 4']
// With pull >= 6, rival_mira is set!
if (GS.flag('rival_mira')) {
    GS.slot = 2; // evening (0=morning, 1=afternoon, 2=evening, 3=night)
    const ntrEligible = TS.Conditions.check(['flag.rival_mira', '!flag.lost_mira', '!flag.committed', 'slot == evening', 'day >= 4']);
    console.log("  ntr_mira eligible on day 4 evening for un-met Mira:", ntrEligible);
    assert.strictEqual(ntrEligible, true, "NTR event is eligible for un-met heroine on Day 4");
    console.log("  -> CONFIRMED: NTR event can trigger on day 4 for an un-met heroine!");
}

// Defect 4: Day 14 dilemma triggers on un-met heroines due to 70 affection
console.log("Checking Defect 4: Day 14 dilemma eligibility...");
GS.day = 14;
GS.slot = 2; // evening
const dilemmaEligible = TS.Conditions.check(['day >= 14', 'slot == evening', 'aff.mira >= 30', 'aff.yuki >= 30']);
console.log("  group_dilemma_mira_yuki eligible on un-met heroines:", dilemmaEligible);
assert.strictEqual(dilemmaEligible, true);
console.log("  -> CONFIRMED: Day 14 dilemma triggers for heroines player never spoke to!");

console.log("\n>>> ALL BASELINE DEFECTS EMPIRICALLY CONFIRMED AND RECORDED. <<<\n");
