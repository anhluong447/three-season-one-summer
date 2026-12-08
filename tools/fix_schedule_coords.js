const fs = require('fs');
const scheds = JSON.parse(fs.readFileSync('data/npc_schedules.json', 'utf8'));

const maps = {};
fs.readdirSync('data/maps').forEach(f => {
  if (f.endsWith('.json')) {
    maps[f.replace('.json', '')] = JSON.parse(fs.readFileSync('data/maps/' + f, 'utf8'));
  }
});

const solidChars = new Set(['b', 't', 'k', 'h', 'x', 'm', 'c', ' ']);

let adjusted = 0;
for (const [npcId, routine] of Object.entries(scheds)) {
  for (const [weather, slots] of Object.entries(routine)) {
    for (const [slot, s] of Object.entries(slots)) {
      const m = maps[s.map];
      if (!m) {
        console.error(`Map not found: ${s.map}`);
        continue;
      }
      let ch = (m.rows[s.y] || '')[s.x];
      if (!ch || solidChars.has(ch)) {
        // Find nearest walkable tile
        let found = false;
        for (let r = 1; r <= 5; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const nx = s.x + dx, ny = s.y + dy;
              if (ny >= 0 && ny < m.rows.length && nx >= 0 && nx < m.rows[ny].length) {
                const nch = m.rows[ny][nx];
                if (nch && !solidChars.has(nch)) {
                  console.log(`Adjusting ${npcId}.${weather}.${slot} on ${s.map} from (${s.x},${s.y}:'${ch}') to (${nx},${ny}:'${nch}')`);
                  s.x = nx;
                  s.y = ny;
                  adjusted++;
                  found = true;
                  break;
                }
              }
            }
            if (found) break;
          }
          if (found) break;
        }
      }
    }
  }
}

if (adjusted > 0) {
  fs.writeFileSync('data/npc_schedules.json', JSON.stringify(scheds, null, 2), 'utf8');
  console.log(`Saved adjustments (${adjusted} coordinates fixed).`);
} else {
  console.log('All schedule coordinates are already 100% walkable!');
}
