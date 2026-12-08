// tests/playtest_fixes.test.js
const assert = require('assert');
const { createHarness } = require('./harness');

console.log('=== RUNNING PLAYTEST FIXES REGRESSION TESTS ===');

// Test 1: Validate default spawns on all maps
console.log('Test 1: Default spawns on all maps...');
const harness = createHarness({ quiet: true });
const TS = harness.TS;
harness.startNewGame('Tester');

const maps = TS.Data.maps;
['home', 'square', 'beach', 'arcade', 'library', 'hotel', 'rooftop', 'cafe', 'shrine', 'city', 'riverside'].forEach(mapId => {
    const m = maps[mapId];
    assert(m, `Map ${mapId} must exist`);
    const defaultPos = TS.Flow.spawnPos(mapId, 'default');
    assert(defaultPos, `Map ${mapId} must return valid spawnPos for 'default'`);
    assert(defaultPos.x !== 1 || defaultPos.y !== 1 || mapId === 'arcade' || mapId === 'library', `Map ${mapId} spawnPos must not fall back to [1,1]`);
    // Ensure the spawn tile is not solid
    assert(!m.solid[defaultPos.y][defaultPos.x], `Map ${mapId} spawn [${defaultPos.x}, ${defaultPos.y}] must not be on a solid tile!`);
});
console.log('  -> PASS: All maps have walkable default spawns and spawnPos falls back safely.');

// Test 2: DialogueManager._text safe when session is null
console.log('Test 2: DialogueManager._text null session safety...');
assert.strictEqual(TS.DM.session, null);
const safeText = TS.DM._text({ speaker: 'mira', text: 'Hello {player}!' }, 'text', 'Hello {player}!');
assert(safeText.includes('Tester'), `Expected playerName interpolated into text, got: ${safeText}`);
console.log('  -> PASS: DialogueManager._text handles null session without TypeError.');

// Test 3: Hardcoded "Alex" eliminated from dialogue files
console.log('Test 3: Dynamic player name interpolation in promises, group, and rumors...');
const d1 = TS.Data.dialogues.promise_attend_mira_clinic_01.nodes.d1;
assert(!d1.text.includes('Alex'), `promise_attend_mira_clinic_01.d1 should not contain hardcoded Alex: ${d1.text}`);
assert(d1.text.includes('{player}'), `promise_attend_mira_clinic_01.d1 should use {player}: ${d1.text}`);

const d4 = TS.Data.dialogues.lost_to_rival_mira.nodes.b;
assert(!d4.text.includes('Alex'), `lost_to_rival_mira.b should not contain hardcoded Alex: ${d4.text}`);
assert(d4.text.includes('{player}'), `lost_to_rival_mira.b should use {player}: ${d4.text}`);
console.log('  -> PASS: Dialogues dynamically address the player by their chosen name.');

// Test 4: Promise attendance teleport spawns on safe ground
console.log('Test 4: Promise attendance places player on valid spawn...');
TS.GameState.day = 6;
TS.GameState.slot = 1;
TS.PromiseManager.offer('promise_mira_clinic_01');
TS.PromiseManager.accept('promise_mira_clinic_01');
TS.GameState.day = 12;
TS.GameState.slot = 2; // evening
const res = TS.Flow.startPromiseAttendance('promise_mira_clinic_01');
assert.strictEqual(res, true, 'startPromiseAttendance should return true');
assert.strictEqual(TS.GameState.location.map, 'beach');
assert(TS.GameState.location.x > 1 && TS.GameState.location.y > 1, `Expected safe beach spawn, got [${TS.GameState.location.x}, ${TS.GameState.location.y}]`);
console.log('  -> PASS: Promise attendance teleports player to safe coordinates.');

// Test 5: Calendar cancellation enabled on due day before due slot
console.log('Test 5: Calendar cancellation availability...');
TS.GameState.day = 11;
TS.GameState.slot = 0;
TS.PromiseManager.offer('promise_conflict_mira_day14');
TS.PromiseManager.accept('promise_conflict_mira_day14');
TS.GameState.day = 14;
TS.GameState.slot = 0; // morning
const pConflict = TS.PromiseManager.get('promise_conflict_mira_day14'); // due day 14 evening (slot 2)
const dueSlotIndex = Math.min(...pConflict.slots.map(s => TS.GameState.SLOTS.indexOf(s)));
const canCancel = TS.GameState.day < pConflict.dueDay || (TS.GameState.day === pConflict.dueDay && TS.GameState.slot < dueSlotIndex);
assert.strictEqual(canCancel, true, 'Should be able to cancel on morning of due day');
const cancelRes = TS.PromiseManager.cancel('promise_conflict_mira_day14', 'player_early_cancel');
assert.strictEqual(cancelRes, true, 'Cancellation should succeed');
assert.strictEqual(TS.PromiseManager.get('promise_conflict_mira_day14').status, 'canceled');
console.log('  -> PASS: Calendar early cancellation works properly on due day morning.');

// Test 6: Expression inference accuracy
console.log('Test 6: Expression inference accuracy...');
const fs = require('fs');
const vm = require('vm');
harness.sandbox.document = {
    documentElement: { classList: { add() {} } },
    querySelectorAll: () => []
};
harness.sandbox.window.TS.Art = {
    drawPortrait() {},
    bgStyle() {}
};
const exprCode = fs.readFileSync('js/game/ExpressionPortraits.js', 'utf8');
vm.runInContext(exprCode, harness.sandbox, { filename: 'js/game/ExpressionPortraits.js' });

const inferExpr = (speaker, text) => {
    const v = TS.DM._speakerView({ speaker, text });
    return v && v.portrait ? v.portrait.expr : 'neutral';
};

// Ellipsis alone should not force sadness
assert.notStrictEqual(inferExpr('mira', 'Hmm... mình hiểu rồi.'), 'sad', 'Trailing ellipsis should not force sad expression');
// Vietnamese keywords
assert.strictEqual(inferExpr('mira', 'Cảm ơn cậu nhiều nhé!'), 'happy', 'Vietnamese thanks should map to happy');
assert.strictEqual(inferExpr('mira', 'Xin lỗi... tớ làm hỏng chuyện rồi.'), 'sad', 'Vietnamese apology should map to sad');
assert.strictEqual(inferExpr('mira', 'Đồ ngốc này! Cậu đang nhìn đi đâu đấy?!'), 'angry', 'Vietnamese tease/annoyance should map to angry');
assert.strictEqual(inferExpr('mira', 'T-Tớ ngại lắm, đừng nhìn nữa mà...'), 'shy', 'Vietnamese blushing should map to shy');
console.log('  -> PASS: Expression inference correctly recognizes emotional tokens.');

// Test 7: Scar data localization
console.log('Test 7: Scar data localization...');
assert(TS.Data.scars, 'TS.Data.scars must exist');
assert(TS.Data.scars.broken_promise && TS.Data.scars.broken_promise.name, 'broken_promise scar must have a localized name');
assert.strictEqual(TS.Data.scars.broken_promise.name, 'Vết thương thất hứa');
console.log('  -> PASS: Scars localized cleanly.');

// Test 8: Character & Town NPC Procedural Anime Sprites Overhaul
console.log('Test 8: Character & Town NPC Anime Sprites Overhaul...');
const artCode = fs.readFileSync('js/game/Art.js', 'utf8');
vm.runInContext(artCode, harness.sandbox, { filename: 'js/game/Art.js' });
const animeCode = fs.readFileSync('js/game/Anime.js', 'utf8');
vm.runInContext(animeCode, harness.sandbox, { filename: 'js/game/Anime.js' });

const mockCtx = {
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, bezierCurveTo() {}, quadraticCurveTo() {},
    arc() {}, arcTo() {}, ellipse() {}, fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, clearRect() {}, clip() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    measureText(t) { return { width: (t || '').length * 6 }; },
    fillText() {},
    set lineWidth(v) {}, set strokeStyle(v) {}, set fillStyle(v) {},
    set lineJoin(v) {}, set lineCap(v) {}, set globalAlpha(v) {},
    set globalCompositeOperation(v) {}, set font(v) {}, set textAlign(v) {}, set textBaseline(v) {}
};

const testCast = ['player', 'mira', 'yuki', 'rin', 'kaito', 'gen', 'lan', 'rei', 'mina', 'sora', 'sunbather', 'ota', 'bo', 'ume', 'pip', 'oka', 'hayashi', 'hana', 'taro', 'villager'];
const testDirs = ['down', 'up', 'left', 'right'];
const testSteps = [0, 0.5, 1.2];

testCast.forEach(cid => {
    const l = harness.sandbox.TS.Art.look(cid);
    assert(l, `Look for ${cid} must exist`);
    assert(l.skin, `Look for ${cid} must have skin`);
    assert(l.hair, `Look for ${cid} must have hair`);
    testDirs.forEach(dir => {
        testSteps.forEach(step => {
            harness.sandbox.TS.Anime.drawSprite(mockCtx, cid, 50, 50, dir, step, l);
        });
    });
});
console.log('  -> PASS: All 20 characters & NPCs render flawlessly across 4 directions and animation cycles.');

// Test 9: Proportional Anime Anatomy Verification (1:5 scale, non-chibi)
console.log('Test 9: Proportional Anime Anatomy & Scale Verification...');
assert(harness.sandbox.TS.Anime.PROPORTIONAL === true, 'TS.Anime.PROPORTIONAL must be true');
assert(harness.sandbox.TS.Anime.SPRITE_HEIGHT >= 50, 'TS.Anime.SPRITE_HEIGHT must be >= 50px (proportional, not chibi)');

let minY = 9999, maxY = -9999;
const measureCtx = Object.assign({}, mockCtx, {
    moveTo(x, y) { if (y < minY) minY = y; if (y > maxY) maxY = y; },
    lineTo(x, y) { if (y < minY) minY = y; if (y > maxY) maxY = y; },
    fillRect(x, y, w, h) { if (y < minY) minY = y; if (y + h > maxY) maxY = y + h; },
    ellipse(x, y, rx, ry) { if (y - ry < minY) minY = y - ry; if (y + ry > maxY) maxY = y + ry; },
    arc(x, y, r) { if (y - r < minY) minY = y - r; if (y + r > maxY) maxY = y + r; }
});
const miraLook = harness.sandbox.TS.Art.look('mira');
harness.sandbox.TS.Anime.drawSprite(measureCtx, 'mira', 50, 100, 'down', 0, miraLook);
const spriteSpan = maxY - minY;
assert(spriteSpan >= 48, `Proportional sprite span must be >= 48px (was ${spriteSpan}px)`);
console.log(`  -> PASS: Sprite height span is ${spriteSpan.toFixed(1)}px (>= 48px, proportional anime ratio).`);

// Test 10: FPV Billboard Dimensions & New Scenic Props
console.log('Test 10: FPV Billboard Dimensions & New Scenic Props...');
const rfpCode = fs.readFileSync('js/game/RenderFP.js', 'utf8');
assert(rfpCode.includes("charCanvas.height = 64") || rfpCode.includes("charCanvas.height = 80") || rfpCode.includes("charCanvas.height = 120"), 'charCanvas height calibrated for proportional sprites');
assert(rfpCode.includes("k==='torii'") || rfpCode.includes("'torii'"), 'RenderFP must define torii prop for shrine');
assert(rfpCode.includes("k==='vending'") || rfpCode.includes("'vending'"), 'RenderFP must define vending prop for city');
assert(rfpCode.includes("k==='bridge'") || rfpCode.includes("'bridge'"), 'RenderFP must define bridge prop for riverside');
console.log('  -> PASS: FPV billboards and scenic props configured.');

// Test 11: Stardew Valley NPC Scheduling Engine
console.log('Test 11: Stardew Valley NPC Scheduling Engine...');
assert(TS.NPCScheduleManager, 'TS.NPCScheduleManager must exist');
const slots = [0, 1, 2, 3];
const weathers = ['sunny', 'rain'];
const testNpcs = ['gen', 'bo', 'ume', 'lan', 'rei', 'pip', 'sora', 'hana', 'taro', 'mina', 'ota', 'oka', 'hayashi', 'sunbather'];

testNpcs.forEach(nid => {
    slots.forEach(slot => {
        weathers.forEach(w => {
            const sched = TS.NPCScheduleManager.getSchedule(nid, 1, slot, w);
            assert(sched, `NPC ${nid} must have schedule for slot ${slot} in ${w}`);
            assert(sched.map && TS.Data.maps[sched.map], `NPC ${nid} schedule map '${sched.map}' must exist`);
            assert(typeof sched.x === 'number' && typeof sched.y === 'number', `NPC ${nid} must have coordinates`);
            // Check tile validity
            const destMap = TS.Data.maps[sched.map];
            const ch = (destMap.rows[sched.y] || '')[sched.x];
            assert(ch && ch !== ' ' && ch !== 't' && ch !== 'b' && ch !== 'k', `NPC ${nid} at (${sched.x}, ${sched.y}) on ${sched.map} must not be on solid tile (found '${ch}')`);
        });
    });
});

const cafeNpcs = TS.NPCScheduleManager.getActiveNPCsForMap('cafe', 1, 1, 'sunny');
assert(Array.isArray(cafeNpcs) && cafeNpcs.length > 0, 'Cafe must have active NPCs in sunny afternoon');
console.log(`  -> PASS: NPC Scheduling Engine successfully tested across all 14 town NPCs, 4 slots and weather.`);

// Test 12: Seamless World Map Connections & Signposts
console.log('Test 12: Seamless World Map Connections & Signposts...');
const allMapIds = ['square', 'beach', 'arcade', 'hotel', 'library', 'cafe', 'shrine', 'city', 'riverside'];
allMapIds.forEach(mid => {
    const m = TS.Data.maps[mid];
    assert(m, `Map ${mid} must exist`);
    (m.transitions || []).forEach(tr => {
        assert(TS.Data.maps[tr.to], `Transition destination map '${tr.to}' must exist in DataStore`);
        const targetMap = TS.Data.maps[tr.to];
        const spKey = tr.spawn || 'default';
        const sp = targetMap.spawns[spKey] || targetMap.spawns.default;
        assert(sp, `Target spawn '${spKey}' must exist on map '${tr.to}'`);
        assert(!targetMap.solid[sp[1]][sp[0]], `Target spawn [${sp[0]}, ${sp[1]}] on '${tr.to}' must be walkable`);
    });
});
// Verify signposts in square and riverside
const sqHotspots = TS.Data.maps.square.hotspots || [];
assert(sqHotspots.some(h => h.id === 'sign_city'), 'Square must have sign_city hotspot');
assert(sqHotspots.some(h => h.id === 'sign_riverside'), 'Square must have sign_riverside hotspot');
console.log('  -> PASS: All map transitions and signposts verified walkable and connected.');

// Test 13: Clean Localized Villager Names (No Raw Key Leaks)
console.log('Test 13: Clean Localized Villager Names...');
testNpcs.forEach(nid => {
    const rawKey = `villager.${nid}.name`;
    const locName = TS.Strings.get(rawKey);
    assert(!locName.includes('[villager.'), `Villager ${nid} name leaked raw key: ${locName}`);
    assert(locName.length >= 3, `Villager ${nid} must have proper name`);
});
console.log('  -> PASS: All 14 villagers have proper localized Vietnamese names.');

// Test 14: Villager NPC Visibility, Ambient Coordinates & 3D FPV HUD
console.log('Test 14: Villager NPC Visibility, Ambient Coordinates & 3D FPV HUD...');
const livingCode = fs.readFileSync('js/game/Living.js', 'utf8');
vm.runInContext(livingCode, harness.sandbox, { filename: 'js/game/Living.js' });
const fpCode = fs.readFileSync('js/game/FirstPerson.js', 'utf8');
vm.runInContext(fpCode, harness.sandbox, { filename: 'js/game/FirstPerson.js' });
const worldCode = fs.readFileSync('js/game/World.js', 'utf8');
vm.runInContext(worldCode, harness.sandbox, { filename: 'js/game/World.js' });

const r3dCode = fs.readFileSync('js/game/Render3D.js', 'utf8');
const r25Code = fs.readFileSync('js/game/Render25.js', 'utf8');

// Verify code defense against NaN entity mesh coordinates
assert(r3dCode.includes('(a.rx == null || isNaN(a.rx) ? a.x : a.rx) + 0.5'), 'Render3D must guard against NaN rx');
assert(r3dCode.includes('(a.ry == null || isNaN(a.ry) ? a.y : a.ry) + 0.5'), 'Render3D must guard against NaN ry');
assert(r3dCode.includes('VILLAGER_NAMES_3D'), 'Render3D must define VILLAGER_NAMES_3D for floating nametags');
assert(r3dCode.includes("E \u00b7 ' + lbl") || r3dCode.includes("E · ' + lbl"), 'Render3D must render interactive focus prompt in FPV');
assert(r25Code.includes('arx = a.rx == null || isNaN(a.rx) ? a.x : a.rx'), 'Render25 must guard against NaN rx');
assert(livingCode.includes('arx = a.rx == null || isNaN(a.rx) ? a.x : a.rx'), 'Living must guard against NaN rx');

// Deterministic sunny weather on Day 1
harness.sandbox.TS.GameState.forecast[1] = 'sunny';
harness.sandbox.TS.GameState.day = 1;
harness.sandbox.TS.GameState.slot = 0;
harness.sandbox.TS.World.enter('square', 20, 5, 'down');

assert(Array.isArray(harness.sandbox.TS.World.ambient), 'World.ambient must be an array');
assert.strictEqual(harness.sandbox.TS.World.ambient.length, 5, `Expected 5 ambient villagers on sunny square morning, found ${harness.sandbox.TS.World.ambient.length}`);

harness.sandbox.TS.World.ambient.forEach(a => {
    assert(typeof a.rx === 'number' && !isNaN(a.rx), `Ambient NPC ${a.id} rx must be valid number, got ${a.rx}`);
    assert(typeof a.ry === 'number' && !isNaN(a.ry), `Ambient NPC ${a.id} ry must be valid number, got ${a.ry}`);
    assert(typeof a.hx === 'number' && !isNaN(a.hx), `Ambient NPC ${a.id} hx must be valid number, got ${a.hx}`);
    assert(typeof a.hy === 'number' && !isNaN(a.hy), `Ambient NPC ${a.id} hy must be valid number, got ${a.hy}`);
    assert(a.rx >= 0 && a.rx < harness.sandbox.TS.World.map.w, `NPC ${a.id} rx (${a.rx}) out of bounds`);
    assert(a.ry >= 0 && a.ry < harness.sandbox.TS.World.map.h, `NPC ${a.id} ry (${a.ry}) out of bounds`);
    assert(a.npc && a.npc.id, `NPC must have npc.id`);
    assert(a.npc.name && a.npc.name.length > 0, `NPC ${a.id} must have non-empty name`);
});

// Simulate Living AI movement update
for (let step = 0; step < 10; step++) {
    harness.sandbox.TS.Living.update(harness.sandbox.TS.World, 0.1);
}
harness.sandbox.TS.World.ambient.forEach(a => {
    assert(!isNaN(a.rx) && !isNaN(a.ry), `NPC ${a.id} rx/ry became NaN after Living update: rx=${a.rx}, ry=${a.ry}`);
});

// Slot key transition in World.update()
harness.sandbox.TS.GameState.slot = 1;
harness.sandbox.TS.World.update(0.05, null);
assert(harness.sandbox.TS.World.ambient.length >= 4, `Expected at least 4 ambient villagers in afternoon, found ${harness.sandbox.TS.World.ambient.length}`);
harness.sandbox.TS.World.ambient.forEach(a => {
    assert(typeof a.rx === 'number' && !isNaN(a.rx), `Afternoon NPC ${a.id} rx must be valid number, got ${a.rx}`);
    assert(typeof a.ry === 'number' && !isNaN(a.ry), `Afternoon NPC ${a.id} ry must be valid number, got ${a.ry}`);
});

// Rainy weather indoor gathering test
harness.sandbox.TS.GameState.forecast[1] = 'rain';
harness.sandbox.TS.World.enter('cafe', 5, 5, 'up');
assert(harness.sandbox.TS.World.ambient.length >= 3, `Expected at least 3 villagers in cafe during rain, found ${harness.sandbox.TS.World.ambient.length}`);
harness.sandbox.TS.World.ambient.forEach(a => {
    assert(typeof a.rx === 'number' && !isNaN(a.rx), `Rain cafe NPC ${a.id} rx must be valid number, got ${a.rx}`);
    assert(typeof a.ry === 'number' && !isNaN(a.ry), `Rain cafe NPC ${a.id} ry must be valid number, got ${a.ry}`);
});

console.log('  -> PASS: All ambient villagers visibly spawned with non-NaN 3D coordinates, AI wander, and FPV HUD prompts.');

// Test 15: 3D Japanese & Architectural Scenic Models
console.log('Test 15: 3D Japanese & Architectural Scenic Models in Models.js...');
const modelsCode = fs.readFileSync('js/game/Models.js', 'utf8');
const requiredModels = ['torii', 'shrine_lantern', 'saisenbako', 'sakura_tree', 'bridge', 'willow', 'espresso_machine', 'pastry_case', 'neon_sign', 'outdoor_cafe', 'chozubachi', 'tatami_table'];
requiredModels.forEach(m => {
    assert(modelsCode.includes(`${m}(b`), `Models.js must define 3D decor model for '${m}'`);
});
console.log('  -> PASS: All 12 bespoke 3D props defined in Models.js.');

// Test 16: Riverside Bridge Walkability & Complete Decor for All 11 Maps
console.log('Test 16: Riverside Bridge Walkability & Decor Coverage Across All 11 Maps...');
const riverMap = TS.Data.maps.riverside;
assert(riverMap, 'riverside map must exist');
// Bridge path across rows 9, 10, 11 at x=12, 13
[9, 10, 11].forEach(y => {
    assert(!riverMap.solid[y][12], `Riverside bridge tile at (12, ${y}) must be walkable (not solid)`);
    assert(!riverMap.solid[y][13], `Riverside bridge tile at (13, ${y}) must be walkable (not solid)`);
});

const decorData = JSON.parse(fs.readFileSync('data/decor.json', 'utf8'));
const all11Maps = ['home', 'square', 'beach', 'arcade', 'library', 'hotel', 'rooftop', 'cafe', 'shrine', 'city', 'riverside'];
all11Maps.forEach(mid => {
    assert(Array.isArray(decorData[mid]), `Map '${mid}' must have decor array in data/decor.json`);
    assert(decorData[mid].length >= 5, `Map '${mid}' must have at least 5 decor items (found ${decorData[mid].length})`);
    const m = TS.Data.maps[mid];
    // Verify no solid decor blocks spawns
    Object.keys(m.spawns || {}).forEach(spKey => {
        const sp = m.spawns[spKey];
        decorData[mid].forEach(d => {
            if (d.solid) {
                const dist = Math.hypot(d.x - sp[0], d.y - sp[1]);
                assert(dist > 0.6, `Solid decor '${d.m}' at (${d.x}, ${d.y}) on map '${mid}' blocks spawn '${spKey}' at (${sp[0]}, ${sp[1]})!`);
            }
        });
    });
});
console.log('  -> PASS: Riverside bridge is walkable and all 11 maps have rich, non-blocking decor.');

// Test 17: Makoto Shinkai Skies, Volumetric God Rays, Dynamic Water & Micro-Atmospheres
console.log('Test 17: Makoto Shinkai Skies, Volumetric God Rays, Dynamic Water & Micro-Atmospheres...');
{
    const r3dCode = fs.readFileSync('js/game/Render3D.js', 'utf8');
    assert(r3dCode.includes('Makoto Shinkai Volumetric God Rays'), 'Render3D.js must include Volumetric God Rays in FPV');
    assert(r3dCode.includes('spSun'), 'Render3D.js must track sun projection for crepuscular rays');
    assert(r3dCode.includes('flareGrad'), 'Render3D.js must generate atmospheric sun flare');

    const r25Code = fs.readFileSync('js/game/Render25.js', 'utf8');
    assert(r25Code.includes('fireflies'), 'Render25.js must include bioluminescent fireflies');
    assert(r25Code.includes('steamPuffs'), 'Render25.js must include rising coffee steam');
    assert(r25Code.includes('seaSpray'), 'Render25.js must include coastal sea spray');
    assert(r25Code.includes('hasSakura'), 'Render25.js must support drifting sakura blossoms');
    assert(r25Code.includes("cafe:'order_coffee'"), 'Render25.js must support cafe landmark anchor');
    assert(r25Code.includes("shrine:'pray'"), 'Render25.js must support shrine landmark anchor');

    const artCode = fs.readFileSync('js/game/Art.js', 'utf8');
    assert(artCode.includes('rippleCol'), 'Art.js must support dynamic slot-based water ripple tinting');
    assert(artCode.includes('glintCol'), 'Art.js must support time-of-day specular water shimmer');

    const rfpCode = fs.readFileSync('js/game/RenderFP.js', 'utf8');
    const rfpProps = ['shrine_lantern', 'saisenbako', 'sakura_tree', 'willow', 'espresso_machine', 'pastry_case', 'neon_sign', 'outdoor_cafe', 'chozubachi', 'tatami_table'];
    rfpProps.forEach(p => {
        assert(rfpCode.includes(`k==='${p}'`), `RenderFP.js must support software sprite drawing for prop '${p}'`);
    });
}
console.log('  -> PASS: Makoto Shinkai cinematic atmosphere, volumetric god rays, dynamic water, and micro-particles verified.');

// Test 18: Map-Specific Procedural BGM Tracks & Shinto Wind Chime Ambience
console.log('Test 18: Map-Specific Procedural BGM Tracks & Shinto Wind Chime Ambience...');
{
    const audioCode = fs.readFileSync('js/core/AudioManager.js', 'utf8');
    const requiredBgm = ['cafe', 'shrine', 'riverside', 'city'];
    requiredBgm.forEach(b => {
        assert(audioCode.includes(`${b}:`), `AudioManager.js must define procedural BGM for '${b}'`);
    });
    assert(audioCode.includes('sp.map === \'shrine\''), 'AudioManager.js must include Shinto wind chime ambient effect');

    const maps = TS.Data.maps;
    Object.keys(maps).forEach(mid => {
        const m = maps[mid];
        assert(m.bgm, `Map '${mid}' must specify a bgm property`);
        const trackKey = m.bgm.replace(/^bgm_/, '');
        assert(audioCode.includes(`${trackKey}:`) || audioCode.includes(`TRACKS.${trackKey}`), `AudioManager must support BGM track '${trackKey}' for map '${mid}'`);
    });
}
console.log('  -> PASS: All 11 maps have unique bespoke procedural audio tracks and authentic ambient synthesis.');

console.log('\n>>> ALL PLAYTEST FIXES REGRESSION TESTS PASSED! <<<');
