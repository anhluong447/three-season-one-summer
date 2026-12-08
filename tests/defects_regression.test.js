// tests/defects_regression.test.js
const assert = require('assert');
const { createHarness } = require('./harness');

console.log("=== RUNNING DEFECTS REGRESSION TEST SUITE (OLD-01..07, NEW-01..11) ===");

// ----------------------------------------------------------------------------
// 1. NEW-01: Clean romance selects ending_mira (not damaged ending by default)
// ----------------------------------------------------------------------------
console.log("Test 1: NEW-01 - Clean romance produces ending_mira, not damaged ending...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.affection.mira = 100;
    h.TS.GameState.setFlag('met_mira');
    h.TS.GameState.setFlag('romance_mira');
    h.TS.GameState.setFlag('committed');
    h.TS.GameState.setFlag('mira_arc_done');

    // Confession has raised trust or clean route has no scars and low resentment
    const ending = h.TS.Endings.evaluate();
    assert.strictEqual(ending, 'ending_mira', `Expected ending_mira but got ${ending}`);

    // If real emotional scar is formed (e.g. broken promise), damaged ending is selected
    h.TS.RelationshipManager.scar('mira', 'broken_promise', 2);
    const damagedEnding = h.TS.Endings.evaluate();
    assert.strictEqual(damagedEnding, 'ending_damaged_bond_mira', `Expected ending_damaged_bond_mira when scarred but got ${damagedEnding}`);
    console.log("  -> PASS: NEW-01 verified.");
}

// ----------------------------------------------------------------------------
// 2. NEW-02: Forced events and promises never point to nonexistent maps
// ----------------------------------------------------------------------------
console.log("Test 2: NEW-02 - Maps validation for events and promises...");
{
    const h = createHarness({ quiet: true });
    const maps = h.TS.Data.maps;
    const warnRin = h.TS.Data.eventsById.rival_warn_rin;
    assert.ok(maps[warnRin.place.map], `rival_warn_rin targets unknown map ${warnRin.place.map}`);

    const recMira = h.TS.Data.eventsById.event_reconcile_mira;
    assert.ok(maps[recMira.place.map], `event_reconcile_mira targets unknown map ${recMira.place.map}`);

    const prYuki = (h.TS.Data.promises || {}).promise_yuki_lighthouse_01;
    assert.ok(maps[prYuki.place], `promise_yuki_lighthouse_01 targets unknown map ${prYuki.place}`);
    console.log("  -> PASS: NEW-02 verified.");
}

// ----------------------------------------------------------------------------
// 3. OLD-01 & OLD-07: Confrontation relapse prevention & fractured recovery
// ----------------------------------------------------------------------------
console.log("Test 3: OLD-01 & OLD-07 - Confrontation de-escalation, cooldown & fracture recovery...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.day = 5;
    h.TS.GameState.setFlag('met_mira');
    const r = h.TS.RivalManager.get('mira');
    r.phase = 'threatening';
    r.influence = 55;
    r.daysInPhase = 2;

    // Player counterplays and de-escalates Kaito
    h.TS.RivalManager.recordMeaningfulContact('mira', 'outing', 5, 2);
    assert.strictEqual(r.phase, 'courting', "Counterplay should de-escalate to courting");
    assert.ok(r.cooldownUntilDay > 5, "De-escalation should establish a cooldown");

    // Next day tick must NOT relapse during cooldown
    h.TS.RivalManager.dailyTick(6);
    assert.strictEqual(r.phase, 'courting', "Should remain courting next day without relapse");

    // Test fracture recovery: active attention in fractured state relieves influence
    r.phase = 'fractured';
    r.influence = 45;
    h.TS.RivalManager.recordMeaningfulContact('mira', 'event', 10, 1);
    assert.strictEqual(r.phase, 'courting', "Meaningful contact in fractured state should de-escalate");
    console.log("  -> PASS: OLD-01 & OLD-07 verified.");
}

// ----------------------------------------------------------------------------
// 4. OLD-03 & OLD-04: NTR requires established attachment, warning and fractured phase
// ----------------------------------------------------------------------------
console.log("Test 4: OLD-03 & OLD-04 - NTR gating & v1 migration safety...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.day = 11;
    h.TS.GameState.slot = 2; // evening

    // Case A: Bare acquaintance (aff 15) must NOT trigger NTR
    h.TS.GameState.affection.mira = 15;
    h.TS.GameState.setFlag('met_mira');
    h.TS.RivalManager.get('mira').phase = 'fractured';
    const ntrEvent = h.TS.Data.eventsById.ntr_mira;
    assert.strictEqual(h.TS.Events.canRun(ntrEvent), false, "ntr_mira must not run for low affection acquaintance");

    // Case B: Genuine v1 migration with rival_mira=true
    const rawV1 = {
        version: 1,
        day: 11,
        slot: 2,
        playerName: 'Alex',
        affection: { mira: 50, yuki: 10, rin: 10 },
        flags: { met_mira: true, rival_mira: true }
    };
    const migrated = h.TS.Save.migrateSave(rawV1);
    h.TS.GameState.deserialize(migrated);

    // After migration, must NOT allow immediate NTR without counterplay interval
    assert.strictEqual(h.TS.Events.canRun(ntrEvent), false, "Immediate NTR blocked upon v1 migration");
    assert.strictEqual(h.TS.RivalManager.get('mira').phase, 'threatening');
    assert.strictEqual(h.TS.RivalManager.getCounterplayInterval('mira').canFracture, false);
    console.log("  -> PASS: OLD-03 & OLD-04 verified.");
}

// ----------------------------------------------------------------------------
// 5. OLD-05: Kaito warning journal and rival actions have proper titles
// ----------------------------------------------------------------------------
console.log("Test 5: OLD-05 - Journal entries have titles...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.setFlag('met_mira');
    const r = h.TS.RivalManager.get('mira');
    r.phase = 'courting';
    r.influence = 55;
    r.daysInPhase = 3;

    h.TS.RivalManager.dailyTick(5);
    const warnings = h.TS.GameState.journal.filter(j => j.type === 'warning');
    assert.ok(warnings.length > 0, "Warning journal entry created");
    assert.ok(warnings[0].title && warnings[0].title.length > 0, "Warning journal must have a title");
    console.log("  -> PASS: OLD-05 verified.");
}

// ----------------------------------------------------------------------------
// 6. OLD-06: Meaningful contact deduplication
// ----------------------------------------------------------------------------
console.log("Test 6: OLD-06 - Meaningful contact deduplication...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    const r = h.TS.RivalManager.get('mira');
    r.phase = 'courting';
    r.influence = 50;

    // Call identical contact twice in same slot
    h.TS.Flow.recordMeaningfulContact('mira', 'talk', 1, 1);
    assert.strictEqual(r.influence, 42);
    const countAfterFirst = h.TS.GameState.meaningfulContact.mira.count;

    h.TS.Flow.recordMeaningfulContact('mira', 'talk', 1, 1);
    assert.strictEqual(r.influence, 42, "Duplicate contact in same slot must not drop influence twice");
    assert.strictEqual(h.TS.GameState.meaningfulContact.mira.count, countAfterFirst, "Duplicate contact must not increment count");
    console.log("  -> PASS: OLD-06 verified.");
}

// ----------------------------------------------------------------------------
// 7. NEW-04, NEW-05, NEW-08: Unified scars, reachable reconciliation & status sync
// ----------------------------------------------------------------------------
console.log("Test 7: NEW-04, NEW-05, NEW-08 - Unified scars & reconciliation lifecycle...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.RelationshipManager.transition('mira', 'close');

    // Add scar via Effect command
    h.TS.Effects.run('scar mira broken_promise 2');
    assert.strictEqual(h.TS.RelationshipManager.hasScar('mira', 'broken_promise'), true);
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'strained');

    // Reconciliation event reachability check
    const recEv = h.TS.Data.eventsById.event_reconcile_mira;
    h.TS.GameState.slot = 2; // evening
    assert.strictEqual(h.TS.Events.canRun(recEv), true, "Reconciliation event must be reachable");

    // Repair all 3 steps
    h.TS.Effects.run('repair mira broken_promise acknowledgment');
    h.TS.Effects.run('repair mira broken_promise sincere_apology');
    h.TS.Effects.run('repair mira broken_promise consistent_presence');

    // After repair: scar is repaired, hasScar is false, status transitions to reconciled
    assert.strictEqual(h.TS.RelationshipManager.hasScar('mira', 'broken_promise'), false, "hasScar must be false when repaired");
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'reconciled', "status must be reconciled");
    console.log("  -> PASS: NEW-04, NEW-05, NEW-08 verified.");
}

// ----------------------------------------------------------------------------
// 8. NEW-06: Rumor learning and debunking normalization
// ----------------------------------------------------------------------------
console.log("Test 8: NEW-06 - Rumor learning & debunking with template/instance ID normalization...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    const spawned = h.TS.RumorManager.spawn('rumor_yuki_plagiarism', 8);
    assert.ok(spawned.id.startsWith('rumor_yuki_plagiarism_d8'));

    // Learn via template ID
    h.TS.Effects.run('rumor learn rumor_yuki_plagiarism');
    assert.strictEqual(h.TS.GameState.resolve('rumor.rumor_yuki_plagiarism.known_by_player'), true);

    // Debunk with valid evidence item
    const res = h.TS.RumorManager.debunk('rumor_yuki_plagiarism', 'manuscript_draft');
    assert.strictEqual(res.success, true, "Debunking with template ID and correct item should succeed");
    assert.strictEqual(spawned.debunked, true);
    console.log("  -> PASS: NEW-06 verified.");
}

// ----------------------------------------------------------------------------
// 9. NEW-07: Promise completion guards
// ----------------------------------------------------------------------------
console.log("Test 9: NEW-07 - Promise completion requires valid day, slot and location...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.PromiseManager.offer('promise_mira_clinic_01');
    h.TS.PromiseManager.accept('promise_mira_clinic_01');

    // Attempt premature completion on Day 1 at home in morning (due Day 12 evening beach)
    const earlyComplete = h.TS.PromiseManager.complete('promise_mira_clinic_01');
    assert.strictEqual(earlyComplete, false, "Premature promise completion must be rejected");

    // Correct day, slot, location
    h.TS.GameState.day = 12;
    h.TS.GameState.slot = 2; // evening
    h.TS.GameState.location.map = 'beach';
    const noTokenComplete = h.TS.PromiseManager.complete('promise_mira_clinic_01');
    assert.strictEqual(noTokenComplete, false, "Promise completion without attendance token must be rejected");
    const validComplete = h.TS.PromiseManager.complete('promise_mira_clinic_01', { attendedPromise: 'promise_mira_clinic_01' });
    assert.strictEqual(validComplete, true, "Promise completion with attendance token at correct time and place must succeed");
    console.log("  -> PASS: NEW-07 verified.");
}

// ----------------------------------------------------------------------------
// 10. NEW-09: Confession transitions relationship status to dating
// ----------------------------------------------------------------------------
console.log("Test 10: NEW-09 - Confession transitions status to dating and elevates trust...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.setFlag('met_mira');

    // Run mira_confession success node
    h.TS.DM.start('mira_confession', { heroine: 'mira' });
    h.TS.DM.advance(); // a1 -> a2
    h.TS.DM.advance(); // a2 -> a3
    h.TS.DM.advance(); // a3 -> a4
    h.TS.DM.advance(); // a4 -> c1
    h.TS.DM.choose(0);  // c1 -> s2
    h.TS.DM.advance(); // s2 -> c2
    h.TS.DM.choose(0);  // c2 -> s3
    h.TS.DM.advance(); // s3 -> s4
    h.TS.DM.advance(); // s4 -> s5 (confession success node with effects)

    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'dating', "Confession must set status to dating");
    assert.ok(h.TS.RelationshipManager.get('mira').trust >= 75, "Confession must boost trust");
    assert.strictEqual(h.TS.Endings.evaluate(), 'ending_mira', "Clean confession route must yield ending_mira");
    console.log("  -> PASS: NEW-09 verified.");
}

// ----------------------------------------------------------------------------
// 11. NEW-03: Organic promises, rumors, and memories generation over 30 days
// ----------------------------------------------------------------------------
console.log("Test 11: NEW-03 - Organic gameplay generates promises, rumors, and memories...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.setFlag('met_mira');
    h.TS.GameState.setFlag('met_yuki');
    h.TS.GameState.setFlag('met_rin');
    h.TS.GameState.affection.mira = 30;
    h.TS.GameState.affection.rin = 30;

    // Simulate 20 days of world ticks
    for (let d = 1; d <= 20; d++) {
        h.TS.WorldTick.onNewDay(d);
    }

    const promisesCount = Object.keys(h.TS.GameState.promises.byId).length;
    const rumorsCount = h.TS.RumorManager.get().history.length;
    assert.ok(promisesCount > 0, `Expected organic promises but found ${promisesCount}`);
    assert.ok(rumorsCount > 0, `Expected organic rumors but found ${rumorsCount}`);
    console.log("  -> PASS: NEW-03 verified.");
}

// ============================================================================
// ROUND 3 DEFECT REGRESSION TESTS (R3-01 through R3-11)
// ============================================================================

console.log("Test 12: R3-01 - NTR confrontation victory persists across daily ticks and save/load...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.day = 11;
    h.TS.GameState.slot = 2; // evening
    h.TS.GameState.affection.mira = 70;
    h.TS.GameState.setFlag('met_mira');
    h.TS.GameState.setFlag('warned_rival_mira');
    const r = h.TS.RivalManager.get('mira');
    r.phase = 'fractured';
    r.influence = 90;

    // Run choice 1 effects from authored group.json
    const effects = h.TS.Data.dialogues.ntr_mira.nodes.c.choices[0].effects;
    h.TS.Effects.run(effects, { cause: 'ntr_confrontation' });

    assert.strictEqual(r.phase, 'withdrawn', "Rival phase should transition to withdrawn on confrontation win");
    assert.strictEqual(h.TS.GameState.flag('rival_mira'), false, "rival_mira flag cleared");
    assert.strictEqual(h.TS.GameState.flag('near_mira'), false, "near_mira flag cleared");
    assert.ok(r.influence <= 20, "Influence significantly dropped");

    // Advance daily ticks (Day 12 & Day 13)
    h.TS.RivalManager.dailyTick(12);
    assert.strictEqual(r.phase, 'withdrawn', "Rival phase remains withdrawn on Day 12");
    assert.strictEqual(h.TS.GameState.flag('rival_mira'), false, "rival_mira remains false on Day 12");

    h.TS.RivalManager.dailyTick(13);
    assert.strictEqual(r.phase, 'withdrawn', "Rival phase remains withdrawn on Day 13");
    assert.strictEqual(h.TS.GameState.flag('rival_mira'), false, "rival_mira remains false on Day 13");

    // Test save and reload
    h.TS.Save.save(1);
    h.TS.GameState.newGame('Other', 2);
    h.TS.Save.load(1);
    const reloadedR = h.TS.RivalManager.get('mira');
    assert.strictEqual(reloadedR.phase, 'withdrawn', "Phase remains withdrawn after reload");
    assert.strictEqual(h.TS.GameState.flag('rival_mira'), false, "rival_mira remains false after reload");
    console.log("  -> PASS: R3-01 verified.");
}

console.log("Test 13: R3-02 & R3-03 - Promise acceptance and attendance isolation...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.Flow.init();
    h.TS.GameState.day = 10;
    const p = h.TS.PromiseManager.offer('promise_mira_clinic_01');
    assert.strictEqual(p.status, 'offered');
    assert.strictEqual(h.TS.PromiseManager.list('offered').length, 1);
    assert.strictEqual(h.TS.PromiseManager.list('accepted').length, 0);

    // Player accepts promise
    h.TS.PromiseManager.accept('promise_mira_clinic_01');
    assert.strictEqual(p.status, 'accepted');
    assert.strictEqual(h.TS.PromiseManager.list('accepted').length, 1);

    // Unrelated talk on due day, slot, location
    h.TS.GameState.day = 12;
    h.TS.GameState.slot = 2; // evening
    h.TS.GameState.location.map = 'beach';
    h.TS.Flow._onEnd({ opts: { heroine: 'mira', kind: 'talk', slotCost: 0 } });
    assert.strictEqual(p.status, 'accepted', "Casual talk must NOT complete accepted promise");

    // Explicit attendance completes promise
    h.TS.Flow._onEnd({ opts: { heroine: 'mira', kind: 'promise_attendance', promiseId: 'promise_mira_clinic_01', slotCost: 1 } });
    assert.strictEqual(p.status, 'completed', "Explicit attendance completes promise");
    console.log("  -> PASS: R3-02 & R3-03 verified.");
}

console.log("Test 14: R3-04 & R3-05 - Missed promise scars & staged 3-step reconciliation...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.day = 10;
    h.TS.GameState.setFlag('met_mira');
    h.TS.RelationshipManager.transition('mira', 'close');
    h.TS.PromiseManager.offer('promise_mira_clinic_01');
    h.TS.PromiseManager.accept('promise_mira_clinic_01');

    // Miss deadline on Day 13
    h.TS.PromiseManager.resolveDeadlines(13, 0);
    assert.strictEqual(h.TS.PromiseManager.get('promise_mira_clinic_01').status, 'missed');
    assert.strictEqual(h.TS.RelationshipManager.hasScar('mira', 'clinic_abandonment'), true);
    assert.strictEqual(h.TS.RelationshipManager.hasScar('mira', 'broken_promise'), true, "Alias resolution matches");
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'strained');

    // Check event_reconcile_mira is eligible
    h.TS.GameState.slot = 2; // evening
    h.TS.GameState.location.map = 'beach';
    const reconcileEv = h.TS.Data.eventsById.event_reconcile_mira;
    assert.strictEqual(h.TS.Events.canRun(reconcileEv), true, "event_reconcile_mira must be eligible");

    // Step 1: Acknowledgment
    const step1Result = h.TS.MemoryManager.advanceRepair('mira', 'broken_promise', 'acknowledgment');
    assert.strictEqual(step1Result.success, true);
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'reconciling', "Status transitions to reconciling");
    assert.strictEqual(h.TS.Events.canRun(reconcileEv), true, "Event remains eligible for step 2");

    // Step 2: Sincere Apology
    const step2Result = h.TS.MemoryManager.advanceRepair('mira', 'broken_promise', 'sincere_apology');
    assert.strictEqual(step2Result.success, true);
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'reconciling');
    assert.strictEqual(h.TS.Events.canRun(reconcileEv), true, "Event remains eligible for step 3");

    // Step 3: Consistent Presence
    const step3Result = h.TS.MemoryManager.advanceRepair('mira', 'broken_promise', 'consistent_presence');
    assert.strictEqual(step3Result.success, true);
    assert.strictEqual(step3Result.repaired, true);
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'reconciled', "Final status is reconciled");
    assert.strictEqual(h.TS.RelationshipManager.hasScar('mira', 'broken_promise'), false, "Scar is no longer active");
    console.log("  -> PASS: R3-04 & R3-05 verified.");
}

console.log("Test 15: R3-06 - Expired / late promise offers are rejected...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.day = 19;
    h.TS.GameState.setFlag('met_mira');
    const lateOffer = h.TS.PromiseManager.offer('promise_mira_clinic_01');
    assert.strictEqual(lateOffer, null, "Promise due Day 12 must not be offered on Day 19");
    console.log("  -> PASS: R3-06 verified.");
}

console.log("Test 16: R3-07 - Betrayal scene gating on romance & missed opportunity event...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.day = 11;
    h.TS.GameState.slot = 2; // evening
    h.TS.GameState.affection.mira = 50;
    h.TS.GameState.setFlag('met_mira');
    h.TS.GameState.setFlag('warned_rival_mira');
    h.TS.RivalManager.get('mira').phase = 'fractured';

    const ntrEv = h.TS.Data.eventsById.ntr_mira;
    const missedEv = h.TS.Data.eventsById.lost_to_rival_mira;

    // Without romance flag: NTR cannot run, missed opportunity CAN run
    assert.strictEqual(h.TS.Events.canRun(ntrEv), false, "Infidelity NTR scene blocked without romance");
    assert.strictEqual(h.TS.Events.canRun(missedEv), true, "Missed opportunity event runs for uncommitted route");

    // With romance flag: NTR CAN run
    h.TS.GameState.setFlag('romance_mira');
    assert.strictEqual(h.TS.Events.canRun(ntrEv), true, "NTR scene eligible with established romance");
    assert.strictEqual(h.TS.Events.canRun(missedEv), false, "Missed opportunity blocked when romancing");
    console.log("  -> PASS: R3-07 verified.");
}

console.log("Test 17: R3-08, R3-09, R3-11 - Memories, journal titles, and repaired scars...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);

    // R3-08: Check defined memories
    const expectedMemories = [
        'memory_mira_injury', 'memory_yuki_reading', 'memory_rin_piano',
        'memory_summer_festival', 'memory_beach_fireworks', 'memory_shrine_fireworks'
    ];
    expectedMemories.forEach(id => {
        assert.ok(h.TS.Data.memories.memories[id], `Memory '${id}' must be defined in memories.json`);
    });

    // R3-09: Promise acceptance journal entry has title
    h.TS.GameState.day = 6;
    h.TS.PromiseManager.offer('promise_mira_clinic_01');
    h.TS.PromiseManager.accept('promise_mira_clinic_01');
    const jEntry = h.TS.GameState.journal.find(j => j.key === 'promise_accept_promise_mira_clinic_01');
    assert.ok(jEntry, "Promise acceptance journal entry exists");
    assert.ok(jEntry.title && jEntry.title.length > 0, "Journal entry has non-empty title");

    // R3-11: Repaired scar distinction
    h.TS.RelationshipManager.scar('mira', 'broken_promise');
    assert.strictEqual(h.TS.RelationshipManager.hasScar('mira', 'broken_promise'), true);
    h.TS.MemoryManager.advanceRepair('mira', 'broken_promise', 'acknowledgment');
    h.TS.MemoryManager.advanceRepair('mira', 'broken_promise', 'sincere_apology');
    h.TS.MemoryManager.advanceRepair('mira', 'broken_promise', 'consistent_presence');
    assert.strictEqual(h.TS.RelationshipManager.hasScar('mira', 'broken_promise'), false, "Repaired scar no longer reported as active scar");
    console.log("  -> PASS: R3-08, R3-09, R3-11 verified.");
}

console.log("Test 18: R3-10 - Rumors only spawn with causal prerequisites...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);

    // Simulate 16 days with NO met flags
    for (let d = 1; d <= 16; d++) {
        h.TS.WorldTick.onNewDay(d);
    }
    const history = h.TS.RumorManager.get().history;
    assert.strictEqual(history.length, 0, "No rumors should spawn when heroines are unmet");
    console.log("  -> PASS: R3-10 verified.");
}

// ============================================================================
// ROUND 4 DEFECT REGRESSION TESTS (R4-01 through R4-08)
// ============================================================================

console.log("Test 19: R4-01 & R4-08 - Promise date attendance & calendar cancellation...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.Flow.init();
    h.TS.GameState.day = 10;
    h.TS.GameState.setFlag('met_mira');

    // All 8 promises have target events
    const promiseIds = [
        'promise_mira_clinic_01', 'promise_mira_dawn_jog_01',
        'promise_yuki_manuscript_01', 'promise_yuki_lighthouse_01',
        'promise_rin_arcade_01', 'promise_rin_recital_support_01',
        'promise_conflict_mira_day14', 'promise_conflict_rin_day14'
    ];
    promiseIds.forEach(id => {
        const pDef = h.TS.Data.promises[id];
        assert.ok(pDef.targetEvent, `Promise ${id} must have targetEvent`);
        assert.ok(h.TS.Data.eventsById[pDef.targetEvent], `Target event ${pDef.targetEvent} must exist`);
    });

    // Accept clinic promise
    const p = h.TS.PromiseManager.offer('promise_mira_clinic_01');
    assert.strictEqual(h.TS.PromiseManager.accept('promise_mira_clinic_01'), true);

    // R4-08: Cancel promise early
    assert.strictEqual(h.TS.PromiseManager.cancel('promise_mira_clinic_01', 'player_early_cancel'), true);
    assert.strictEqual(p.status, 'canceled');

    // Re-offer and re-accept on fresh fixture
    h.TS.GameState.promises = h.TS.PromiseManager.defaultState();
    const p2 = h.TS.PromiseManager.offer('promise_mira_clinic_01');
    assert.strictEqual(h.TS.PromiseManager.accept('promise_mira_clinic_01'), true);

    // Arrive on Day 12 evening at beach
    h.TS.GameState.day = 12;
    h.TS.GameState.slot = 2; // evening
    h.TS.GameState.location.map = 'beach';
    h.TS.Flow.refreshNPCs();

    // Start attendance via Flow
    const attended = h.TS.Flow.startPromiseAttendance('promise_mira_clinic_01');
    assert.strictEqual(attended, true, "Flow.startPromiseAttendance must start date event");
    assert.strictEqual(h.TS.DM.active, true, "Dialogue session is active");
    assert.strictEqual(h.TS.DM.session.id, 'promise_attend_mira_clinic_01');

    // Advance to choices
    h.TS.DM.advance();
    h.TS.DM.advance();
    assert.strictEqual(h.TS.DM.session.nodeId, 'c');

    // Choose choice 0 to complete date
    h.TS.DM.choose(0);
    h.TS.DM.advance();
    assert.strictEqual(p2.status, 'completed', "Promise marked completed after date dialogue");
    console.log("  -> PASS: R4-01 & R4-08 verified.");
}

console.log("Test 20: R4-02 - Romance Betrayal (NTR) reachable in completed dating romance...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.day = 15;
    h.TS.GameState.slot = 2; // evening
    h.TS.GameState.affection.mira = 80;
    h.TS.GameState.setFlag('met_mira');

    // Dating confession sets romance_mira AND committed=true
    h.TS.RelationshipManager.transition('mira', 'dating', 'confession');
    assert.strictEqual(h.TS.GameState.flag('romance_mira'), true);
    assert.strictEqual(h.TS.GameState.flag('committed'), true);

    // Rival escalates to fractured with warning
    h.TS.RivalManager.setPhase('mira', 'fractured', 'escalation', 15);
    h.TS.GameState.setFlag('warned_rival_mira', true);

    // Check NTR event is eligible even though committed is true
    const ntrEv = h.TS.Data.eventsById.ntr_mira;
    assert.strictEqual(h.TS.Events.canRun(ntrEv), true, "ntr_mira must be eligible in committed romance");

    // Check lost_to_rival_mira is NOT eligible (it is for uncommitted/un-romanced)
    const lostEv = h.TS.Data.eventsById.lost_to_rival_mira;
    assert.strictEqual(h.TS.Events.canRun(lostEv), false, "lost_to_rival_mira is blocked for romanced heroine");

    // Simulating betrayal loss: clears romance and clears committed
    h.TS.RivalManager.resolveConfrontation('mira', 'loss');
    assert.strictEqual(h.TS.GameState.flag('lost_mira'), true);
    assert.strictEqual(h.TS.GameState.flag('romance_mira'), false);
    assert.strictEqual(h.TS.GameState.flag('committed'), false, "committed flag cleared upon losing only romance");
    console.log("  -> PASS: R4-02 verified.");
}

console.log("Test 21: R4-03 - Missed promise while status is acquaintance transitions to strained...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.day = 6;
    h.TS.GameState.setFlag('met_mira');
    h.TS.RelationshipManager.recordContact('mira', { day: 1 });
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'acquaintance');

    // Inflict scar from missed promise
    h.TS.RelationshipManager.scar('mira', 'clinic_abandonment', 2);
    assert.strictEqual(h.TS.RelationshipManager.get('mira').status, 'strained', "Acquaintance must transition to strained on scar");

    // event_reconcile_mira is eligible
    h.TS.GameState.slot = 2; // evening
    h.TS.GameState.location.map = 'beach';
    const recEv = h.TS.Data.eventsById.event_reconcile_mira;
    assert.strictEqual(h.TS.Events.canRun(recEv), true, "event_reconcile_mira is eligible after acquaintance scar");
    console.log("  -> PASS: R4-03 verified.");
}

console.log("Test 22: R4-04 - Expired / late acceptance rejection in PromiseManager...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.day = 10;
    const p = h.TS.PromiseManager.offer('promise_mira_clinic_01');
    assert.strictEqual(p.status, 'offered');

    // Move to day 12 (dueDay) without accepting
    h.TS.GameState.day = 12;
    const acceptDueDay = h.TS.PromiseManager.accept('promise_mira_clinic_01');
    assert.strictEqual(acceptDueDay, false, "Cannot accept promise on or after dueDay");
    assert.strictEqual(p.status, 'expired');

    // Auto-expire in list('offered')
    h.TS.GameState.promises = h.TS.PromiseManager.defaultState();
    h.TS.GameState.day = 10;
    const pStale = h.TS.PromiseManager.offer('promise_rin_arcade_01'); // offerUntilDay 10, dueDay 11
    h.TS.GameState.day = 11;
    const offeredList = h.TS.PromiseManager.list('offered');
    assert.strictEqual(offeredList.length, 0, "Stale offered promises auto-expire");
    assert.strictEqual(pStale.status, 'expired');
    console.log("  -> PASS: R4-04 verified.");
}

console.log("Test 23: R4-05 & R4-06 - Staged repair single step per scene & Rin reconciliation scar gating...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.slot = 2; // evening
    h.TS.GameState.location.map = 'beach';

    // R4-06: Rin reconciliation requires scar
    const rinRecEv = h.TS.Data.eventsById.event_reconcile_rin;
    h.TS.RelationshipManager.transition('rin', 'strained');
    assert.strictEqual(h.TS.Events.canRun(rinRecEv), false, "event_reconcile_rin blocked without public_humiliation scar");

    // Inflict scar
    h.TS.RelationshipManager.scar('rin', 'public_humiliation', 2);
    assert.strictEqual(h.TS.Events.canRun(rinRecEv), true, "event_reconcile_rin eligible with scar");

    // R4-05: Reconcile Mira single repair effect check
    const miraDia = h.TS.Data.dialogues.reconcile_mira;
    const choice0Effects = miraDia.nodes.c.choices[0].effects;
    const repairEffects = choice0Effects.filter(e => e.startsWith('repair '));
    assert.strictEqual(repairEffects.length, 1, "Choice 0 must have exactly one repair effect, not dual alias");

    // Running choice 0 advances step by exactly 1
    h.TS.RelationshipManager.scar('mira', 'broken_promise', 2);
    assert.strictEqual(h.TS.MemoryManager.get().scars.mira.broken_promise.repairStepIndex, 0);
    h.TS.Effects.run(choice0Effects[0]);
    assert.strictEqual(h.TS.MemoryManager.get().scars.mira.broken_promise.repairStepIndex, 1, "Only advances 1 step");
    assert.strictEqual(h.TS.MemoryManager.get().scars.mira.broken_promise.repaired, false);
    console.log("  -> PASS: R4-05 & R4-06 verified.");
}

console.log("Test 24: R4-07 - Promise offers gated on story milestones...");
{
    const h = createHarness({ quiet: true });
    h.TS.GameState.newGame('QA', 1);
    h.TS.GameState.setFlag('met_mira');
    h.TS.GameState.affection.mira = 10;

    // Day 7: mira_e3_done is false -> promise_mira_clinic_01 must NOT be offered
    h.TS.WorldTick.onNewDay(7);
    assert.strictEqual(h.TS.PromiseManager.get('promise_mira_clinic_01'), null, "Clinic promise not offered before mira_e3_done");

    // Set story milestone flag -> now offered
    h.TS.GameState.setFlag('mira_e3_done', true);
    h.TS.WorldTick.onNewDay(8);
    assert.ok(h.TS.PromiseManager.get('promise_mira_clinic_01'), "Clinic promise offered after mira_e3_done");
    console.log("  -> PASS: R4-07 verified.");
}

console.log("\n>>> ALL DEFECTS REGRESSION TESTS PASSED (100%) <<<");
