// tests/p5_p6_rumors_reconciliation.test.js
const assert = require('assert');
const { createHarness } = require('./harness');
const { validateData } = require('./validator');

console.log("=== RUNNING PHASE P5 & P6 RUMORS, MEMORIES & RECONCILIATION TESTS ===");

// 1. Data Validator
console.log("Test 1: Full data integrity validation for rumors, network, memories, and reconciliation...");
const val = validateData();
assert.strictEqual(val.valid, true, "Data validation must pass with 0 errors");
console.log("  -> PASS: 0 validation errors.");

// 2. Rumor Spawning & Network Diffusion (T17)
console.log("Test 2: Rumor diffusion along villager adjacency edges & Kaito intel unlock (T17)...");
const h2 = createHarness({ quiet: true });
const TS2 = h2.TS;
TS2.GameState.newGame('Alex', 12345);

// Spawn rumor_rin_arcade on Day 3 (source: kenji)
const rumor = TS2.RumorManager.spawn('rumor_rin_arcade', 3);
assert.notStrictEqual(rumor, null);
assert.strictEqual(rumor.heardBy.includes('kenji'), true);
assert.strictEqual(rumor.heardBy.includes('kaito'), false);
assert.strictEqual(TS2.RivalManager.hasIntel('rin', 'rin_arcade'), false);

// Advance day: Kenji connects to Kaito (edge: kenji -> kaito)
// Force high strength so diffusion roll passes reliably
rumor.strength = 100;
TS2.WorldTick.onNewDay(4);

assert.strictEqual(rumor.heardBy.includes('kaito'), true, "Rumor must diffuse to reachable neighbor Kaito");
// Kaito unlocks intel rin_arcade when he hears and believes the rumor!
assert.strictEqual(TS2.RivalManager.hasIntel('rin', 'rin_arcade'), true, "Kaito must learn rin_arcade intel from rumor network");
console.log("  -> PASS: Rumor diffused along valid network edges and unlocked Kaito intel.");

// 3. Evidence Debunking vs Indelible Truth (T18)
console.log("Test 3: Evidence debunking vs indelible truth (T18)...");
const h3 = createHarness({ quiet: true });
const TS3 = h3.TS;
TS3.GameState.newGame('Alex', 555);

// 3A. True rumor cannot be debunked as false
const trueRumor = TS3.RumorManager.spawn('rumor_rin_arcade', 5);
const debunkTrueRes = TS3.RumorManager.debunk(trueRumor.id, 'some_coin');
assert.strictEqual(debunkTrueRes.success, false);
assert.strictEqual(debunkTrueRes.reason, 'cannot_debunk_truth');
assert.strictEqual(trueRumor.resolved, false, "True rumor cannot be erased by spending coins or false claims");

// 3B. False rumor can be debunked with authentic evidence
const falseRumor = TS3.RumorManager.spawn('rumor_yuki_plagiarism', 8);
TS3.RelationshipManager.get('yuki').trust = 40;

// Debunk with wrong evidence fails
const wrongEvidenceRes = TS3.RumorManager.debunk(falseRumor.id, 'random_item');
assert.strictEqual(wrongEvidenceRes.success, false);
assert.strictEqual(wrongEvidenceRes.reason, 'invalid_evidence');

// Debunk with valid manuscript_draft succeeds
const validEvidenceRes = TS3.RumorManager.debunk(falseRumor.id, 'manuscript_draft');
assert.strictEqual(validEvidenceRes.success, true);
assert.strictEqual(falseRumor.resolved, true);
assert.strictEqual(falseRumor.debunked, true);
assert.strictEqual(TS3.RelationshipManager.get('yuki').trust, 55, "Trust restored upon debunking malicious rumor");
console.log("  -> PASS: Grounded evidence rules enforced; truth is indelible and falsehood is rebuttable.");

// 4. Partial Information & Journal Visibility (T19)
console.log("Test 4: Journal shows only player-known rumors, not omniscient state (T19)...");
const h4 = createHarness({ quiet: true });
const TS4 = h4.TS;
TS4.GameState.newGame('Alex', 777);

const r4 = TS4.RumorManager.spawn('rumor_mira_injury', 4);
assert.strictEqual(TS4.RumorManager.get().knownByPlayer.includes(r4.id), false);
assert.strictEqual(TS4.GameState.journal.some(j => j.type === 'rumor'), false);

// Player learns rumor through interaction / dialogue
TS4.RumorManager.learnByPlayer(r4.id);
assert.strictEqual(TS4.RumorManager.get().knownByPlayer.includes(r4.id), true);
assert.strictEqual(TS4.GameState.journal.some(j => j.type === 'rumor'), true);
console.log("  -> PASS: Journal visibility strictly respects player perspective.");

// 5. Persistent Memories & Scars Lifecycle (T20)
console.log("Test 5: Persistent memories & emotional scars resist naive affection boost (T20)...");
const h5 = createHarness({ quiet: true });
const TS5 = h5.TS;
TS5.GameState.newGame('Alex', 888);

// Record memory
TS5.MemoryManager.record('mira_dawn_training', { heroine: 'mira', day: 2, slot: 0 });
assert.strictEqual(TS5.MemoryManager.has('mira_dawn_training'), true);
assert.strictEqual(TS5.GameState.resolve('memory.mira_dawn_training'), true);
assert.strictEqual(TS5.GameState.resolve('memory.unknown_memory'), false);

// Inflict emotional scar
TS5.MemoryManager.addScar('mira', 'broken_promise', 6);
assert.strictEqual(TS5.RelationshipManager.hasScar('mira', 'broken_promise'), true);
assert.strictEqual(TS5.GameState.resolve('scar.mira.broken_promise.has'), true);
assert.strictEqual(TS5.GameState.resolve('scar.mira.broken_promise.repaired'), false);

// Unrelated affection increase does not erase or repair the scar!
TS5.Affection.add('mira', 30);
assert.strictEqual(TS5.GameState.affection['mira'], 30);
assert.strictEqual(TS5.RelationshipManager.hasScar('mira', 'broken_promise'), true, "Scars persist through affection boosts");
assert.strictEqual(TS5.GameState.resolve('scar.mira.broken_promise.repaired'), false);
console.log("  -> PASS: Memories and scars persist independently of affection changes.");

// 6. Multi-Step Reconciliation without Magical Amnesia (T21)
console.log("Test 6: Multi-step reconciliation requiring ordered repair steps (T21)...");
const h6 = createHarness({ quiet: true });
const TS6 = h6.TS;
TS6.GameState.newGame('Alex', 999);

TS6.MemoryManager.addScar('mira', 'broken_promise', 5);
const scar6 = TS6.MemoryManager.getScar('mira', 'broken_promise');
assert.strictEqual(scar6.steps.length, 3); // acknowledgment, sincere_apology, consistent_presence

// Attempting wrong order (skipping acknowledgment)
const wrongStepRes = TS6.MemoryManager.advanceRepair('mira', 'broken_promise', 'sincere_apology');
assert.strictEqual(wrongStepRes.success, false);
assert.strictEqual(wrongStepRes.reason, 'wrong_step_order');

// Step 1: acknowledgment
const step1Res = TS6.MemoryManager.advanceRepair('mira', 'broken_promise', 'acknowledgment');
assert.strictEqual(step1Res.success, true);
assert.strictEqual(step1Res.repaired, false);

// Step 2: sincere_apology
const step2Res = TS6.MemoryManager.advanceRepair('mira', 'broken_promise', 'sincere_apology');
assert.strictEqual(step2Res.success, true);
assert.strictEqual(step2Res.repaired, false);

// Step 3: consistent_presence
const step3Res = TS6.MemoryManager.advanceRepair('mira', 'broken_promise', 'consistent_presence');
assert.strictEqual(step3Res.success, true);
assert.strictEqual(step3Res.repaired, true);
assert.strictEqual(scar6.repaired, true);
assert.strictEqual(TS6.GameState.resolve('scar.mira.broken_promise.repaired'), true);
console.log("  -> PASS: Ordered multi-step reconciliation pipeline validated.");

// 7. Post-Breakup Dialogue & Closure (T22)
console.log("Test 7: Post-breakup & closure scenes across heroines (T22)...");
const h7 = createHarness({ quiet: true });
const TS7 = h7.TS;
TS7.GameState.newGame('Alex', 321);

// Run reconcile_rin dialogue
TS7.DialogueManager.start('reconcile_rin');
assert.strictEqual(TS7.DialogueManager.active, true);
TS7.DialogueManager.advance();
assert.strictEqual(TS7.DialogueManager.view.type, 'choice');

// Choose choice 2: Offer bittersweet closure without possession
TS7.DialogueManager.choose(2);
assert.strictEqual(TS7.DialogueManager.session.nodeId, 'c3');
assert.strictEqual(TS7.RelationshipManager.get('rin').status, 'closure');
TS7.DialogueManager.advance();
assert.strictEqual(TS7.DialogueManager.active, false);
console.log("  -> PASS: Post-breakup closure arc successfully executed.");

// 8. Complete Save & Load Round-Trip (T23)
console.log("Test 8: Save & load round-trip with rumors, memories, and scars state (T23)...");
const h8 = createHarness({ quiet: true });
const TS8 = h8.TS;
TS8.GameState.newGame('Alex', 444);

TS8.RumorManager.spawn('rumor_rin_arcade', 2);
TS8.MemoryManager.record('mira_dawn_training', { heroine: 'mira', day: 2 });
TS8.MemoryManager.addScar('yuki', 'breach_of_privacy', 3);
TS8.MemoryManager.advanceRepair('yuki', 'breach_of_privacy', 'respectful_distance');

const serialized = TS8.GameState.serialize();
const serializedJson = JSON.stringify(serialized);

const h8_load = createHarness({ quiet: true });
const TS8_load = h8_load.TS;
const restored = JSON.parse(serializedJson);
TS8_load.GameState.deserialize(restored);

assert.strictEqual(TS8_load.RumorManager.get().active.length, 1);
assert.strictEqual(TS8_load.RumorManager.get().active[0].templateId, 'rumor_rin_arcade');
assert.strictEqual(TS8_load.MemoryManager.has('mira_dawn_training'), true);
const restoredScar = TS8_load.MemoryManager.getScar('yuki', 'breach_of_privacy');
assert.notStrictEqual(restoredScar, null);
assert.strictEqual(restoredScar.repairStepIndex, 1);
assert.strictEqual(restoredScar.acknowledged, true);
console.log("  -> PASS: Save/load round-trip flawlessly preserves rumors, memories, and repair progress.");

console.log("\n>>> ALL PHASE P5 & P6 TESTS PASSED (100%) <<<\n");
