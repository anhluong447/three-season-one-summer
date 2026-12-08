// tests/harness.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT_DIR = path.resolve(__dirname, '..');

const CORE_MODULES = [
    'js/core/util.js',
    'js/core/Strings.js',
    'js/core/Conditions.js',
    'js/core/DataStore.js',
    'js/core/GameState.js',
    'js/core/AffectionManager.js',
    'js/core/Effects.js',
    'js/core/DialogueManager.js',
    'js/core/EventManager.js',
    'js/core/SaveManager.js',
    'js/core/EndingManager.js',
    'js/core/AudioManager.js',
    'js/core/Flow.js'
];

function walk(dir) {
    let results = [];
    fs.readdirSync(dir).forEach(file => {
        const full = path.join(dir, file);
        if (fs.statSync(full).isDirectory()) results = results.concat(walk(full));
        else if (file.endsWith('.json')) results.push(full);
    });
    return results;
}

function loadAllDataFiles() {
    const dataDir = path.join(ROOT_DIR, 'data');
    const files = {};
    walk(dataDir).forEach(p => {
        const rel = path.relative(dataDir, p).replace(/\\/g, '/');
        files[rel] = JSON.parse(fs.readFileSync(p, 'utf8'));
    });
    return files;
}

function createHarness(options = {}) {
    const sandbox = {
        console: console,
        Math: Math,
        Date: Date,
        JSON: JSON,
        parseInt: parseInt,
        parseFloat: parseFloat,
        isNaN: isNaN,
        isFinite: isFinite,
        Array: Array,
        Object: Object,
        String: String,
        Number: Number,
        Boolean: Boolean,
        RegExp: RegExp,
        performance: { now: () => Date.now() },
        setTimeout: (fn) => fn(),
        clearTimeout: () => {},
    };
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;
    sandbox.document = undefined;

    vm.createContext(sandbox);

    // Load any modules registered in tools/modules.json that are in js/core/
    let moduleList = CORE_MODULES;
    const modulesJsonPath = path.join(ROOT_DIR, 'tools/modules.json');
    if (fs.existsSync(modulesJsonPath)) {
        const manifest = JSON.parse(fs.readFileSync(modulesJsonPath, 'utf8'));
        moduleList = manifest.filter(m => m.startsWith('js/core/'));
    }

    for (const mod of moduleList) {
        const modPath = path.join(ROOT_DIR, mod);
        const code = fs.readFileSync(modPath, 'utf8');
        vm.runInContext(code, sandbox, { filename: mod });
    }

    const TS = sandbox.TS;
    TS.quiet = options.quiet !== undefined ? options.quiet : true;

    // Load all data
    const files = options.dataFiles || loadAllDataFiles();
    TS.Data.loadFiles(files);
    TS.Strings.setLang(options.lang || 'vi');
    TS.Flow.init();

    return {
        sandbox,
        TS,
        startNewGame(name = 'Player') {
            TS.Flow.newGame(name);
            return TS.GameState;
        },
        advanceSlot(n = 1) {
            const steps = [];
            TS.Flow._advance(n, steps);
            return steps;
        },
        advanceDays(count) {
            for (let i = 0; i < count * 4; i++) {
                this.advanceSlot();
            }
        },
        saveSlot(slotNum = 1) {
            return TS.Save.save(slotNum);
        },
        loadSlot(slotNum = 1) {
            return TS.Save.load(slotNum);
        },
        runDialogue(dialogueId, choiceCallback) {
            const d = TS.Data.dialogues[dialogueId];
            if (!d) throw new Error(`Dialogue ${dialogueId} not found`);
            let currentNodeId = d.initialNode || 'start' || Object.keys(d.nodes)[0];
            const log = [];
            let steps = 0;

            while (currentNodeId && currentNodeId !== 'end' && steps < 100) {
                steps++;
                const node = d.nodes[currentNodeId];
                if (!node) break;
                log.push({ nodeId: currentNodeId, text: node.text, speaker: node.speaker });

                // Apply node effects
                if (node.effects) {
                    node.effects.forEach(eff => TS.Effects.run(eff));
                }

                if (node.choices && node.choices.length > 0) {
                    const available = node.choices.filter(c => {
                        return !c.cond || TS.Conditions.checkAll(c.cond);
                    });
                    if (available.length === 0) break;
                    const choiceIndex = choiceCallback ? choiceCallback(node, available) : 0;
                    const chosen = available[choiceIndex] || available[0];
                    if (chosen.effects) {
                        chosen.effects.forEach(eff => TS.Effects.run(eff));
                    }
                    currentNodeId = chosen.next;
                } else {
                    currentNodeId = node.next;
                }
            }
            return log;
        }
    };
}

module.exports = {
    createHarness,
    loadAllDataFiles
};
