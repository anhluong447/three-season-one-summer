// tests/p0_baseline.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createHarness } = require('./harness');
const { validateData } = require('./validator');

console.log("=== RUNNING PHASE P0 BASELINE REGRESSION TESTS ===");

// 1. Data validation test
console.log("Test 1: Full data integrity validation...");
const valResult = validateData();
assert.strictEqual(valResult.valid, true, "Data validation must pass with 0 errors");
assert.strictEqual(valResult.errors.length, 0);
assert.strictEqual(valResult.counts.heroines, 3);
assert.strictEqual(valResult.counts.dialogues >= 96, true);
assert.strictEqual(valResult.counts.events >= 54, true);
assert.strictEqual(valResult.counts.endings >= 12, true);
console.log(`  -> PASS: ${valResult.counts.dialogues} dialogues, ${valResult.counts.events} events, ${valResult.counts.endings} endings, 3 heroines validated.`);

// 2. New game start & day transition
console.log("Test 2: Headless game initialization and day advancement...");
const harness = createHarness({ quiet: true });
const GS = harness.startNewGame('TestHero');
assert.strictEqual(GS.playerName, 'TestHero');
assert.strictEqual(GS.day, 1);
assert.strictEqual(GS.slot, 0);

// Advance 4 slots to reach day 2
harness.advanceSlot(); // slot 1 (noon)
assert.strictEqual(GS.slot, 1);
harness.advanceSlot(); // slot 2 (afternoon)
assert.strictEqual(GS.slot, 2);
harness.advanceSlot(); // slot 3 (evening)
assert.strictEqual(GS.slot, 3);
harness.advanceSlot(); // slot 0 of day 2
assert.strictEqual(GS.day, 2);
assert.strictEqual(GS.slot, 0);
console.log("  -> PASS: Advanced from Day 1 to Day 2 without JS exceptions.");

// 3. Save/Load round-trip serialization
console.log("Test 3: Save and load round-trip determinism...");
GS.money = 500;
GS.setFlag('test_flag_p0', true);
const savedOk = harness.saveSlot(1);
assert.strictEqual(savedOk, true, "Save to slot 1 should succeed");

// Mutate state in memory
GS.money = 10;
GS.day = 15;
GS.setFlag('test_flag_p0', false);

// Reload from slot 1
const loadedOk = harness.loadSlot(1);
assert.strictEqual(loadedOk, true, "Load from slot 1 should succeed");
assert.strictEqual(GS.money, 500, "Money should restore to 500");
assert.strictEqual(GS.day, 2, "Day should restore to 2");
assert.strictEqual(GS.flag('test_flag_p0'), true, "Flag test_flag_p0 should restore to true");
console.log("  -> PASS: Save/load round-trip restored exact state.");

// 4. Standalone HTML Build Integrity
console.log("Test 4: Standalone HTML build verification...");
const htmlPath = path.join(__dirname, '../Three Seasons_ One Summer.html');
assert.strictEqual(fs.existsSync(htmlPath), true, "Standalone HTML file must exist");
const htmlContent = fs.readFileSync(htmlPath, 'utf8');
assert.ok(htmlContent.includes('window.TS_DATA = {'), "HTML bundle must embed window.TS_DATA");
assert.ok(htmlContent.includes('<!-- core (DOM-free) -->'), "HTML bundle must embed core modules");
assert.ok(htmlContent.includes('<!-- game (browser) -->'), "HTML bundle must embed game modules");
console.log(`  -> PASS: Standalone HTML bundle present and valid (${(htmlContent.length / 1024 / 1024).toFixed(2)} MB).`);

console.log("\n>>> ALL PHASE P0 BASELINE TESTS PASSED! <<<\n");
