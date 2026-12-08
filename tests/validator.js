// tests/validator.js
const { createHarness, loadAllDataFiles } = require('./harness');

function validateData(options = {}) {
    const harness = createHarness({ quiet: true });
    const TS = harness.TS;
    const errors = [];
    const warnings = [];

    // 1. Check Dialogues
    const dialogues = TS.Data.dialogues;
    const dialogueIds = Object.keys(dialogues);

    dialogueIds.forEach(did => {
        const d = dialogues[did];
        if (!d.nodes || Object.keys(d.nodes).length === 0) {
            errors.push(`[Dialogue] ${did} has no nodes!`);
            return;
        }

        const nodeIds = new Set(Object.keys(d.nodes));
        const visited = new Set();
        const startNode = d.initialNode || (d.nodes['start'] ? 'start' : Object.keys(d.nodes)[0]);
        const queue = startNode ? [startNode] : [];

        while (queue.length > 0) {
            const nid = queue.shift();
            if (visited.has(nid)) continue;
            visited.add(nid);

            const node = d.nodes[nid];
            if (!node) continue;

            if (node.next) {
                if (typeof node.next === 'string' && node.next !== 'end') {
                    if (!nodeIds.has(node.next)) {
                        errors.push(`[Dialogue] ${did}.${nid}.next references unknown node '${node.next}'`);
                    } else if (!visited.has(node.next)) {
                        queue.push(node.next);
                    }
                } else if (typeof node.next === 'object') {
                    for (const [outcome, targetNode] of Object.entries(node.next)) {
                        if (targetNode !== 'end') {
                            if (!nodeIds.has(targetNode)) {
                                errors.push(`[Dialogue] ${did}.${nid}.next[${outcome}] references unknown node '${targetNode}'`);
                            } else if (!visited.has(targetNode)) {
                                queue.push(targetNode);
                            }
                        }
                    }
                }
            }

            if (node.choices) {
                node.choices.forEach((c, idx) => {
                    if (c.next && c.next !== 'end') {
                        if (!nodeIds.has(c.next)) {
                            errors.push(`[Dialogue] ${did}.${nid}.c${idx}.next references unknown node '${c.next}'`);
                        } else if (!visited.has(c.next)) {
                            queue.push(c.next);
                        }
                    }
                    if (c.cond) {
                        const condList = Array.isArray(c.cond) ? c.cond : [c.cond];
                        condList.forEach(expr => {
                            // Test condition validation
                            try {
                                TS.Conditions.check(expr);
                            } catch (e) {
                                errors.push(`[Condition] Invalid choice cond '${expr}' in ${did}.${nid}.c${idx}: ${e.message}`);
                            }
                        });
                    }
                    if (c.effects) {
                        c.effects.forEach(eff => {
                            // Check effect parsing
                            const cmd = eff.trim().split(/\s+/)[0];
                            if (!cmd) errors.push(`[Effect] Empty effect in ${did}.${nid}.c${idx}`);
                        });
                    }
                });
            }
        }

        // Unreachable nodes warning
        nodeIds.forEach(nid => {
            if (!visited.has(nid) && nid !== 'start') {
                warnings.push(`[Dialogue] Unreachable node: ${did}.${nid}`);
            }
        });
    });

    // 2. Check Events
    const events = TS.Data.events;
    const seenEventIds = new Set();

    events.forEach(e => {
        if (!e.id) {
            errors.push(`[Event] Missing ID in event from ${e._file}`);
            return;
        }
        if (seenEventIds.has(e.id)) {
            errors.push(`[Event] Duplicate event ID: ${e.id}`);
        }
        seenEventIds.add(e.id);

        if (e.dialogue && !dialogues[e.dialogue]) {
            errors.push(`[Event] ${e.id} references unknown dialogue '${e.dialogue}'`);
        }

        // Semantic Check: Place map must exist
        if (e.place && e.place.map) {
            if (!TS.Data.maps[e.place.map]) {
                errors.push(`[Event] ${e.id} place.map references unknown map '${e.place.map}'`);
            }
        }

        if (e.cond) {
            const condList = Array.isArray(e.cond) ? e.cond : [e.cond];
            condList.forEach(expr => {
                try {
                    TS.Conditions.check(expr);
                    // Semantic Check: Status enums
                    if (typeof expr === 'string') {
                        const mRel = expr.match(/rel\.\w+\.status\s+(in|==)\s+([\w,]+)/);
                        if (mRel) {
                            const validStatuses = TS.RelationshipManager.STATUSES;
                            const statuses = mRel[2].split(',').map(s => s.trim());
                            statuses.forEach(s => {
                                if (validStatuses.indexOf(s) < 0) {
                                    errors.push(`[Semantic Condition] Invalid relationship status '${s}' in event ${e.id} cond '${expr}'`);
                                }
                            });
                        }
                    }
                } catch (e2) {
                    errors.push(`[Condition] Invalid event cond '${expr}' in ${e.id}: ${e2.message}`);
                }
            });
        }
    });

    // 3. Check Endings
    const endings = TS.Data.endings;
    const seenEndingIds = new Set();
    endings.forEach(end => {
        if (!end.id) {
            errors.push(`[Ending] Missing ID in ending`);
            return;
        }
        if (seenEndingIds.has(end.id)) {
            errors.push(`[Ending] Duplicate ending ID: ${end.id}`);
        }
        seenEndingIds.add(end.id);

        if (end.cond) {
            const condList = Array.isArray(end.cond) ? end.cond : [end.cond];
            condList.forEach(expr => {
                try {
                    TS.Conditions.check(expr);
                } catch (e) {
                    errors.push(`[Condition] Invalid ending cond '${expr}' in ${end.id}: ${e.message}`);
                }
            });
        }
    });

    // 4. Check Heroines and Schedules
    TS.Data.heroineIds.forEach(hid => {
        if (!TS.Data.characters[hid]) {
            errors.push(`[Heroine] Missing character definition for '${hid}'`);
        }
        if (!TS.Data.schedules[hid]) {
            errors.push(`[Heroine] Missing schedule definition for '${hid}'`);
        }
    });

    // 5. Semantic Check: Promises
    const promises = TS.Data.promises || {};
    const mems = (TS.Data.memories && TS.Data.memories.memories) || {};
    const scars = (TS.Data.memories && TS.Data.memories.scars) || {};

    Object.keys(promises).forEach(pid => {
        const pr = promises[pid];
        if (pr.place && !TS.Data.maps[pr.place]) {
            errors.push(`[Promise] ${pid} references unknown place map '${pr.place}'`);
        }
        (pr.effectsOnMiss || []).forEach(eff => {
            const parts = eff.trim().split(/\s+/);
            if (parts[0] === 'scar' && !scars[parts[2]]) {
                errors.push(`[Promise] ${pid} effectsOnMiss references undefined scar '${parts[2]}'`);
            }
        });
    });

    // Semantic Check: Memory & Scar references in dialogues
    Object.keys(dialogues).forEach(did => {
        const d = dialogues[did];
        Object.keys(d.nodes || {}).forEach(nid => {
            const node = d.nodes[nid];
            (node.effects || []).forEach(eff => {
                const parts = eff.trim().split(/\s+/);
                if (parts[0] === 'memory' && parts[1] === 'record' && !mems[parts[2]]) {
                    errors.push(`[Memory] ${did}.${nid} records undefined memory '${parts[2]}'`);
                }
                if (parts[0] === 'scar' && !scars[parts[2]]) {
                    errors.push(`[Scar] ${did}.${nid} applies undefined scar '${parts[2]}'`);
                }
            });
            (node.choices || []).forEach((c, idx) => {
                (c.effects || []).forEach(eff => {
                    const parts = eff.trim().split(/\s+/);
                    if (parts[0] === 'memory' && parts[1] === 'record' && !mems[parts[2]]) {
                        errors.push(`[Memory] ${did}.${nid}.c${idx} records undefined memory '${parts[2]}'`);
                    }
                    if (parts[0] === 'scar' && !scars[parts[2]]) {
                        errors.push(`[Scar] ${did}.${nid}.c${idx} applies undefined scar '${parts[2]}'`);
                    }
                });
            });
        });
    });

    // 6. Semantic Check: Villager Network
    const net = TS.Data.villager_network || {};
    if (net.edges) {
        const villagers = TS.Data.villagers || {};
        net.edges.forEach((edge, idx) => {
            const validSource = villagers[edge.from] || TS.Data.characters[edge.from] || edge.from === 'kaito';
            const validTarget = villagers[edge.to] || TS.Data.characters[edge.to] || edge.to === 'kaito';
            if (!validSource) errors.push(`[Villager Network] Edge ${idx} unknown source '${edge.from}'`);
            if (!validTarget) errors.push(`[Villager Network] Edge ${idx} unknown target '${edge.to}'`);
            if (edge.location && !TS.Data.maps[edge.location]) {
                errors.push(`[Villager Network] Edge ${idx} unknown map location '${edge.location}'`);
            }
        });
    }

    // 7. Semantic Check: All 11 Maps & Seamless Walking Transitions
    const expectedMaps = ['home', 'square', 'beach', 'library', 'hotel', 'arcade', 'rooftop', 'cafe', 'shrine', 'city', 'riverside'];
    expectedMaps.forEach(mid => {
        const m = TS.Data.maps && TS.Data.maps[mid];
        if (!m) {
            errors.push(`[Map] Expected map '${mid}' is missing!`);
            return;
        }
        if (!m.spawns || !m.spawns.default) {
            errors.push(`[Map] ${mid} missing 'default' spawn point`);
        }
        (m.transitions || []).forEach((t, idx) => {
            if (!t.to || !TS.Data.maps[t.to]) {
                errors.push(`[Map] ${mid} transition #${idx} targets invalid map '${t.to}'`);
            } else if (t.spawn) {
                const targetMap = TS.Data.maps[t.to];
                if (!targetMap.spawns || !targetMap.spawns[t.spawn]) {
                    errors.push(`[Map] ${mid} transition #${idx} targets missing spawn '${t.spawn}' on map '${t.to}'`);
                }
            }
        });
    });

    // 8. Semantic Check: NPC Schedules
    const scheds = TS.Data.npc_schedules || {};
    const solidChars = new Set(['b', 't', 'k', 'h', 'x', 'm', 'c', ' ']);
    for (const [npcId, routine] of Object.entries(scheds)) {
        for (const [weather, slots] of Object.entries(routine)) {
            for (const [slot, s] of Object.entries(slots)) {
                const m = TS.Data.maps && TS.Data.maps[s.map];
                if (!m) {
                    errors.push(`[Schedule] ${npcId}.${weather}.${slot} references unknown map '${s.map}'`);
                    continue;
                }
                const ch = (m.rows[s.y] || '')[s.x];
                if (!ch || solidChars.has(ch)) {
                    errors.push(`[Schedule] ${npcId}.${weather}.${slot} on map '${s.map}' at (${s.x}, ${s.y}) is solid ('${ch}')`);
                }
            }
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
        counts: {
            dialogues: dialogueIds.length,
            events: events.length,
            endings: endings.length,
            heroines: TS.Data.heroineIds.length
        }
    };
}

if (require.main === module) {
    console.log("Running comprehensive data validation...");
    const result = validateData();
    console.log(`Counts:`, result.counts);
    console.log(`Warnings (${result.warnings.length}):`);
    result.warnings.slice(0, 10).forEach(w => console.warn(`  ${w}`));
    if (result.warnings.length > 10) console.warn(`  ... and ${result.warnings.length - 10} more`);

    if (result.errors.length > 0) {
        console.error(`\nValidation ERRORS (${result.errors.length}):`);
        result.errors.forEach(e => console.error(`  ${e}`));
        process.exit(1);
    } else {
        console.log(`\nData validation passed successfully with 0 errors!`);
    }
}

module.exports = { validateData };
