// tests/run_all.js
const path = require('path');

const testFiles = [
    './validator.js',
    './p0_baseline.test.js',
    './p1_rivalry.test.js',
    './p2_p3_psychology_promises.test.js',
    './p4_kaito_planner.test.js',
    './p5_p6_rumors_reconciliation.test.js',
    './legacy_migration_fixtures.test.js',
    './defects_regression.test.js',
    './playtest_fixes.test.js',
    './balance_sim.js'
];

console.log("==================================================");
console.log("RUNNING COMPLETE THREE SEASONS TEST SUITE");
console.log("==================================================");

let allPassed = true;
let passedCount = 0;

for (const file of testFiles) {
    console.log(`\n--- Running ${file} ---`);
    try {
        const fullPath = require.resolve(file);
        delete require.cache[fullPath];
        require(file);
        passedCount++;
        console.log(`  -> COMPLETED: ${file}`);
    } catch (e) {
        console.error(`FAILED: ${file}`);
        console.error(e.message || e);
        if (e.stack) console.error(e.stack);
        allPassed = false;
        break;
    }
}

console.log("\n==================================================");
if (allPassed) {
    console.log(`ALL ${passedCount} TEST SUITES PASSED SUCCESSFULLY!`);
} else {
    console.error("SOME TESTS FAILED!");
    process.exit(1);
}
console.log("==================================================");
