// tests/p2_p3_psychology_promises.test.js
const assert = require('assert');
const { createHarness } = require('./harness');

console.log("=== RUNNING PHASE P2 & P3 PSYCHOLOGY & PROMISES REGRESSION TESTS ===");

const harness = createHarness({ quiet: true });
const GS = harness.startNewGame('Shin');
const TS = harness.TS;

// 1. P2: Relationship dimensions initialization & atomic clamping
console.log("Test 1: Verifying relationship dimensions initialization & clamping [0, 100]...");
const rm = TS.RelationshipManager;
assert.ok(rm, "RelationshipManager must be loaded");

const miraRel = rm.get('mira');
assert.strictEqual(miraRel.trust, 50);
assert.strictEqual(miraRel.security, 50);
assert.strictEqual(miraRel.resentment, 0);
assert.strictEqual(miraRel.status, 'unmet');

// Test clamping
rm.apply('mira', { trust: 80, security: -99, resentment: 150 });
assert.strictEqual(miraRel.trust, 100, "Trust should clamp at 100");
assert.strictEqual(miraRel.security, 0, "Security should clamp at 0");
assert.strictEqual(miraRel.resentment, 100, "Resentment should clamp at 100");
console.log("  -> PASS: Initial values and clamping strictly adhere to [0, 100].");

// 2. P2: Affection vs Trust distinction
console.log("Test 2: High affection does not imply high trust; broken promises cause resentment...");
const gs2 = harness.startNewGame('Jun');
// Boost affection to 90, but drop trust to 15
TS.Affection.add('yuki', 90);
rm.apply('yuki', { trust: -35, resentment: 40 });
const yukiRel = rm.get('yuki');

assert.strictEqual(gs2.affection.yuki, 90, "Affection is high");
assert.strictEqual(yukiRel.trust, 15, "Trust is severely damaged");
assert.strictEqual(yukiRel.resentment, 40, "Resentment is elevated");

// Test condition evaluation via TS.Conditions
const highAffCond = TS.Conditions.check('aff.yuki >= 80');
const highTrustCond = TS.Conditions.check('rel.yuki.trust >= 60');
const highResentCond = TS.Conditions.check('rel.yuki.resentment >= 30');

assert.strictEqual(highAffCond, true, "Affection condition passes");
assert.strictEqual(highTrustCond, false, "Trust condition fails as intended");
assert.strictEqual(highResentCond, true, "Resentment condition evaluates correctly");
console.log("  -> PASS: Affection and Trust are decoupled and evaluate independently in conditions.");

// 3. P2: Scars and status transition invariants
console.log("Test 3: Scars and status transitions...");
rm.scar('yuki', 'manuscript_neglect', 2);
assert.strictEqual(rm.hasScar('yuki', 'manuscript_neglect'), true);
assert.strictEqual(TS.Conditions.check('rel.yuki.has_scar.manuscript_neglect'), true);

// Test status transition
rm.transition('rin', 'dating');
assert.strictEqual(rm.get('rin').status, 'dating');
assert.strictEqual(gs2.flag('romance_rin'), true, "Synchronized romance flag");
assert.strictEqual(gs2.flag('committed'), true, "Synchronized committed flag");

// Test invariant: 'lost' cannot transition directly to 'dating'
rm.transition('rin', 'lost');
assert.strictEqual(rm.get('rin').status, 'lost');
assert.strictEqual(gs2.flag('lost_rin'), true);

rm.transition('rin', 'dating'); // should be blocked
assert.strictEqual(rm.get('rin').status, 'lost', "Direct transition from lost to dating must be rejected");
console.log("  -> PASS: Scars tracked and status transition invariants enforced.");

// 4. P3: Promises offer, accept, and completion
console.log("Test 4: Promise offer, accept, and completion...");
const pm = TS.PromiseManager;
assert.ok(pm, "PromiseManager must be loaded");

const p1 = pm.offer('promise_mira_clinic_01');
assert.strictEqual(p1.id, 'promise_mira_clinic_01');
assert.strictEqual(p1.status, 'offered');

const accepted = pm.accept('promise_mira_clinic_01');
assert.strictEqual(accepted, true);
assert.strictEqual(p1.status, 'accepted');

// Reset Mira trust to 50 for testing complete
rm.apply('mira', { trust: 50 - rm.get('mira').trust, security: 50 - rm.get('mira').security });
assert.strictEqual(rm.get('mira').trust, 50);

// Complete promise at valid scheduled time and place
GS.day = 12;
GS.slot = 2; // evening
GS.location.map = 'beach';
pm.complete('promise_mira_clinic_01', { day: 12, slot: 'evening', location: 'beach', sourceAction: 'attended_event' });
assert.strictEqual(p1.status, 'completed');
assert.strictEqual(rm.get('mira').trust, 58, "Trust should increase by 8 on completion");
assert.strictEqual(rm.get('mira').security, 60, "Security should increase by 10 on completion");
console.log("  -> PASS: Promise offered, accepted, and completed with effects applied.");

// 5. P3: Conflicting commitments detection
console.log("Test 5: Conflicting commitments detection on same day/slot...");
const conflict1 = pm.offer('promise_conflict_mira_day14');
const conflict2 = pm.offer('promise_conflict_rin_day14');

pm.accept('promise_conflict_mira_day14');
assert.strictEqual(conflict1.hasConflict, false, "No conflict before second promise accepted");

pm.accept('promise_conflict_rin_day14');
assert.strictEqual(conflict1.hasConflict, true, "First promise flagged with conflict");
assert.strictEqual(conflict2.hasConflict, true, "Second promise flagged with conflict");
assert.strictEqual(TS.Conditions.check('promise.has_conflict'), true, "Condition promise.has_conflict is true");
console.log("  -> PASS: Conflict detected between overlapping commitments.");

// 6. P3: Deadline resolution & missed promise consequences
console.log("Test 6: Missed promise penalties upon deadline expiration...");
// Create an accepted promise due on Day 11 Evening (offered on Day 10)
GS.day = 10;
const clinicPromise = pm.offer('promise_rin_arcade_01');
pm.accept('promise_rin_arcade_01'); // Due Day 11 Evening
assert.strictEqual(clinicPromise.status, 'accepted');

const initialRinTrust = rm.get('rin').trust;
const initialRinResent = rm.get('rin').resentment;

// Fast-forward past deadline (e.g. Day 12 Morning)
pm.resolveDeadlines(12, 0);
assert.strictEqual(clinicPromise.status, 'missed', "Promise should be marked missed");
assert.ok(rm.get('rin').trust < initialRinTrust, "Trust must drop on missed promise");
assert.ok(rm.get('rin').resentment > initialRinResent, "Resentment must rise on missed promise");
assert.strictEqual(rm.hasScar('rin', 'arcade_broken_trust'), true, "Scar formed on missed promise");

// Second call should be idempotent (no double penalty)
const trustAfterMiss = rm.get('rin').trust;
pm.resolveDeadlines(12, 0);
assert.strictEqual(rm.get('rin').trust, trustAfterMiss, "No duplicate penalty on subsequent resolution");
console.log("  -> PASS: Overdue promise missed with severe trust penalty and scar; resolution is idempotent.");

// 7. P2/P3: Save & Load round-trip persistence
console.log("Test 7: Save & Load round-trip with full psychology & promises state...");
harness.saveSlot(2);

// Mutate in memory
rm.apply('rin', { trust: -20 });
pm.get('promise_rin_arcade_01').status = 'completed';

// Reload
harness.loadSlot(2);
const reloadedRinRel = rm.get('rin');
const reloadedPromise = pm.get('promise_rin_arcade_01');

assert.strictEqual(reloadedRinRel.trust, trustAfterMiss, "Reloaded trust should match saved state");
assert.strictEqual(reloadedPromise.status, 'missed', "Reloaded promise status should match saved state");
assert.strictEqual(rm.hasScar('rin', 'arcade_broken_trust'), true, "Reloaded scars intact");
console.log("  -> PASS: Save/load successfully preserves all psychological metrics, promises, and scars.");

console.log("\n>>> ALL PHASE P2 & P3 TESTS PASSED! <<<\n");
