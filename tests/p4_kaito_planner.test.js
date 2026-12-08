// tests/p4_kaito_planner.test.js
const assert = require('assert');
const { createHarness } = require('./harness');
const { validateData } = require('./validator');

console.log("=== RUNNING PHASE P4 KAITO PLANNER & ROUTE DIFFERENTIATION TESTS ===");

// 1. Data validator
console.log("Test 1: Validating all data including new rival events and dialogue...");
const val = validateData();
assert.strictEqual(val.valid, true, "Data validation must pass");
console.log("  -> PASS: Data validation passed with 0 errors.");

// 2. Determinism & replayability
console.log("Test 2: Seed determinism & replayability (T09)...");
function runSim(seed) {
    const harness = createHarness({ quiet: true });
    const TS = harness.TS;
    TS.GameState.newGame('Alex', seed);

    ['mira', 'yuki', 'rin'].forEach(h => {
        TS.GameState.setFlag('met_' + h, true);
        TS.GameState.affection[h] = 20;
    });

    const log = [];
    for (let d = 1; d <= 10; d++) {
        TS.GameState.day = d;
        TS.WorldTick.onNewDay(d);
        ['mira', 'yuki', 'rin'].forEach(h => {
            const r = TS.RivalManager.get(h);
            if (r.lastActionDay === d) {
                log.push({ day: d, heroine: h, action: r.lastAction, influence: r.influence, phase: r.phase });
            }
        });
    }
    return log;
}

const log1 = runSim(12345);
const log2 = runSim(12345);
assert.strictEqual(log1.length > 0, true, "Simulation must record actions");
assert.strictEqual(log1.length, log2.length, "Logs must have identical length");
for (let i = 0; i < log1.length; i++) {
    assert.strictEqual(log1[i].day, log2[i].day);
    assert.strictEqual(log1[i].heroine, log2[i].heroine);
    assert.strictEqual(log1[i].action, log2[i].action);
    assert.strictEqual(log1[i].influence, log2[i].influence);
    assert.strictEqual(log1[i].phase, log2[i].phase);
}
console.log("  -> PASS: Determinism verified across independent identical runs.");

// 3. Partial Information & Intel Prerequisite
console.log("Test 3: Partial information & Rin secret gating (T10)...");
const h3 = createHarness({ quiet: true });
const TS3 = h3.TS;
TS3.GameState.newGame('Alex', 42);
TS3.GameState.setFlag('met_rin', true);
TS3.GameState.affection['rin'] = 25;

TS3.WorldTick.onNewDay(1);
const rRin = TS3.RivalManager.get('rin');
assert.strictEqual(rRin.phase, 'observing');
assert.strictEqual(TS3.RivalManager.hasIntel('rin', 'rin_piano'), false);
assert.strictEqual(TS3.RivalManager.hasIntel('rin', 'rin_arcade'), false);

rRin.phase = 'courting';
const sharedActionDef = TS3.Data.rival_actions['shared_interest'];
const utilWithoutIntel = TS3.RivalManager.evaluateActionUtility('rin', 'shared_interest', sharedActionDef, 2);
assert.strictEqual(utilWithoutIntel, -999, "Kaito cannot act on secrets he does not know");

TS3.RivalManager.addIntel('rin', 'rin_piano');
assert.strictEqual(TS3.RivalManager.hasIntel('rin', 'rin_piano'), true);
const utilWithIntel = TS3.RivalManager.evaluateActionUtility('rin', 'shared_interest', sharedActionDef, 2);
assert.strictEqual(utilWithIntel > 0, true, "Utility becomes positive once intel is learned");
console.log("  -> PASS: Intel knowledge gating verified.");

// 4. Warning -> response window -> crisis progression
console.log("Test 4: Warning -> response window -> crisis ordering (T11)...");
const h4 = createHarness({ quiet: true });
const TS4 = h4.TS;
TS4.GameState.newGame('Alex', 999);
TS4.GameState.setFlag('met_mira', true);
TS4.GameState.affection['mira'] = 20;

TS4.WorldTick.onNewDay(1);
const r4 = TS4.RivalManager.get('mira');
assert.strictEqual(r4.phase, 'observing');

r4.influence = 30;
r4.daysInPhase = 3;
TS4.WorldTick.onNewDay(2);
assert.strictEqual(r4.phase, 'courting');

r4.influence = 55;
r4.daysInPhase = 3;
TS4.WorldTick.onNewDay(3);
assert.strictEqual(r4.phase, 'threatening');
assert.strictEqual(r4.warningCount, 1);
assert.strictEqual(TS4.GameState.journal.some(j => j.type === 'warning'), true);

const warnEvent = TS4.Data.eventsById['rival_warn_mira'];
assert.notStrictEqual(warnEvent, undefined);
assert.strictEqual(TS4.Conditions.check(warnEvent.cond), true);

// In threatening phase: 1 day in phase cannot cause immediate fracture
r4.influence = 80;
TS4.WorldTick.onNewDay(4);
assert.strictEqual(r4.phase, 'threatening', "Threatening cannot fracture within 1 day");

// After 2+ days window elapses and continued neglect
r4.daysInPhase = 2;
TS4.WorldTick.onNewDay(5);
assert.strictEqual(r4.phase, 'fractured');
assert.strictEqual(TS4.GameState.flag('rival_mira'), true);
console.log("  -> PASS: Warning before crisis and minimum 2-day response window verified.");

// 5. Counterplay in guard_mira via trust de-escalates Kaito
console.log("Test 5: Counterplay in guard_mira via trust de-escalates Kaito (T12)...");
const h5 = createHarness({ quiet: true });
const TS5 = h5.TS;
TS5.GameState.newGame('Alex', 555);
TS5.GameState.setFlag('met_mira', true);
TS5.GameState.setFlag('near_mira', true);
const r5 = TS5.RivalManager.get('mira');
r5.phase = 'threatening';
r5.influence = 50;
TS5.RelationshipManager.get('mira').trust = 55;
TS5.RelationshipManager.get('mira').security = 40;

TS5.DialogueManager.start('guard_mira');
assert.strictEqual(TS5.DialogueManager.active, true);
TS5.DialogueManager.advance();
assert.strictEqual(TS5.DialogueManager.view.type, 'choice');
TS5.DialogueManager.choose(0); // Choose option 0: sincere presence

assert.strictEqual(TS5.DialogueManager.session.nodeId, 'p');
assert.strictEqual(r5.influence, 25);
assert.strictEqual(TS5.RelationshipManager.get('mira').trust, 65);
assert.strictEqual(TS5.RelationshipManager.get('mira').security, 50);
assert.strictEqual(r5.phase, 'courting');
TS5.DialogueManager.advance();
assert.strictEqual(TS5.DialogueManager.active, false);
console.log("  -> PASS: Counterplay successfully de-escalates Kaito and boosts trust.");

// 6. Counterplay fails when trust is too low
console.log("Test 6: Counterplay fails when player lacks trust (T13)...");
const h6 = createHarness({ quiet: true });
const TS6 = h6.TS;
TS6.GameState.newGame('Alex', 777);
TS6.GameState.setFlag('met_mira', true);
TS6.GameState.setFlag('near_mira', true);
const r6 = TS6.RivalManager.get('mira');
r6.phase = 'threatening';
r6.influence = 50;
TS6.RelationshipManager.get('mira').trust = 30; // Low trust!
TS6.RelationshipManager.get('mira').resentment = 10;

TS6.DialogueManager.start('guard_mira');
TS6.DialogueManager.advance();
TS6.DialogueManager.choose(0);

assert.strictEqual(TS6.DialogueManager.session.nodeId, 'pf');
assert.strictEqual(TS6.RelationshipManager.get('mira').resentment, 25);
assert.strictEqual(TS6.DialogueManager.view.speaker, 'mira');
assert.strictEqual(TS6.DialogueManager.view.node.expr, 'angry');
console.log("  -> PASS: Low trust failure branch verified.");

// 7. Jealous macho confrontation damages relationship
console.log("Test 7: Jealous confrontation damages relationship & inflicts scars (T14)...");
const h7 = createHarness({ quiet: true });
const TS7 = h7.TS;
TS7.GameState.newGame('Alex', 888);
TS7.GameState.setFlag('met_yuki', true);
TS7.GameState.setFlag('near_yuki', true);
TS7.RelationshipManager.get('yuki').trust = 50;

TS7.DialogueManager.start('guard_yuki');
TS7.DialogueManager.advance();
TS7.DialogueManager.choose(1); // Choose option 1: angry shout

assert.strictEqual(TS7.DialogueManager.session.nodeId, 'q');
assert.strictEqual(TS7.RelationshipManager.get('yuki').trust, 15);
assert.strictEqual(TS7.RelationshipManager.get('yuki').resentment, 40); // 25 * 1.6 = 40 resentment!
assert.strictEqual(TS7.RelationshipManager.hasScar('yuki', 'breach_of_privacy'), true);
console.log("  -> PASS: Aggressive confrontation causes trust drop and emotional scar.");

// 8. Voluntary Kaito withdrawal on secure, attentive relationship
console.log("Test 8: Voluntary Kaito withdrawal on secure bond (T15)...");
const h8 = createHarness({ quiet: true });
const TS8 = h8.TS;
TS8.GameState.newGame('Alex', 101);
TS8.GameState.setFlag('met_mira', true);
const r8 = TS8.RivalManager.get('mira');
r8.phase = 'courting';

TS8.RelationshipManager.get('mira').trust = 85;
TS8.RelationshipManager.get('mira').security = 90;
TS8.RelationshipManager.get('mira').resentment = 0;
TS8.RivalManager.recordMeaningfulContact('mira', 'outing', 5, 1);

const withdrawDef = TS8.Data.rival_actions['withdraw'];
const util8 = TS8.RivalManager.evaluateActionUtility('mira', 'withdraw', withdrawDef, 5);
assert.strictEqual(util8 > 0, true);

TS8.GameState.day = 5;
TS8.WorldTick.onNewDay(5);
assert.strictEqual(r8.phase, 'withdrawn');
assert.strictEqual(TS8.GameState.flag('near_mira'), false);
assert.strictEqual(TS8.GameState.flag('rival_mira'), false);
console.log("  -> PASS: Voluntary withdrawal verified.");

// 9. Route differentiation across all heroines
console.log("Test 9: Route differentiation across all heroines (T16)...");
const h9 = createHarness({ quiet: true });
const TS9 = h9.TS;

assert.notStrictEqual(TS9.Data.dialogues['guard_mira'], undefined);
assert.notStrictEqual(TS9.Data.dialogues['guard_yuki'], undefined);
assert.notStrictEqual(TS9.Data.dialogues['guard_rin'], undefined);

const textMira = TS9.Data.dialogues['guard_mira'].nodes['a'].text;
const textYuki = TS9.Data.dialogues['guard_yuki'].nodes['a'].text;
const textRin = TS9.Data.dialogues['guard_rin'].nodes['a'].text;

assert.notStrictEqual(textMira, textYuki);
assert.notStrictEqual(textYuki, textRin);
assert.notStrictEqual(textMira, textRin);

const choiceMira = TS9.Data.dialogues['guard_mira'].nodes['c'].choices[0].text;
const choiceYuki = TS9.Data.dialogues['guard_yuki'].nodes['c'].choices[0].text;
const choiceRin = TS9.Data.dialogues['guard_rin'].nodes['c'].choices[0].text;

assert.strictEqual(choiceMira.indexOf('Mira') >= 0, true);
assert.strictEqual(choiceYuki.indexOf('Yuki') >= 0, true);
assert.strictEqual(choiceRin.indexOf('Rin') >= 0, true);
console.log("  -> PASS: Heroines have completely unique narrative scenes and choices.");

console.log("\n>>> ALL PHASE P4 TESTS PASSED (100%) <<<\n");
