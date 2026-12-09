/*
 * Authored map graph + grid collision for the browser E2E.
 * Reads data/maps, data/tiles and data/decor (the same content the build
 * bundles) so the test walks real authored transitions instead of hardcoded
 * key sequences.
 */
import fs from 'node:fs';
import path from 'node:path';

export function loadMapModels(dataRoot) {
  const tiles = JSON.parse(fs.readFileSync(path.join(dataRoot, 'tiles.json'), 'utf8'));
  const decor = JSON.parse(fs.readFileSync(path.join(dataRoot, 'decor.json'), 'utf8'));
  const models = new Map();
  for (const file of fs.readdirSync(path.join(dataRoot, 'maps'))) {
    if (!file.endsWith('.json')) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(dataRoot, 'maps', file), 'utf8'));
    const width = raw.rows[0]?.length ?? 0;
    const solid = raw.rows.map((row) => [...row].map((ch) => tiles[ch]?.solid !== false));
    for (const item of decor[raw.id] ?? []) {
      if (item.solid !== true) continue;
      const w = item.w ?? 1;
      const h = item.h ?? 1;
      for (let dy = 0; dy < h; dy += 1) {
        for (let dx = 0; dx < w; dx += 1) {
          const x = Math.floor(item.x ?? 0) + dx;
          const y = Math.floor(item.y ?? 0) + dy;
          if (solid[y]?.[x] !== undefined) solid[y][x] = true;
        }
      }
    }
    models.set(raw.id, { ...raw, width, solid });
  }
  return models;
}

export function transitionTo(models, fromId, toId) {
  return (models.get(fromId)?.transitions ?? []).find((entry) => entry.to === toId) ?? null;
}

/** First map on the authored path from `fromId` towards `toId`. */
export function nextHop(models, fromId, toId) {
  const queue = [fromId];
  const seen = new Set([fromId]);
  const prev = new Map();
  while (queue.length) {
    const current = queue.shift();
    for (const transition of models.get(current)?.transitions ?? []) {
      if (seen.has(transition.to)) continue;
      seen.add(transition.to);
      prev.set(transition.to, current);
      if (transition.to === toId) {
        let cursor = toId;
        while (prev.get(cursor) !== fromId) {
          const parent = prev.get(cursor);
          if (parent === undefined) return null;
          cursor = parent;
        }
        return cursor;
      }
      queue.push(transition.to);
    }
  }
  return null;
}

/** Arrow-key directions from `start` to any cell accepted by `goal`. */
export function pathCells(model, start, goal) {
  const key = (x, y) => `${x},${y}`;
  const queue = [{ x: start.x, y: start.y }];
  const seen = new Set([key(start.x, start.y)]);
  const prev = new Map();
  const dirs = [
    ['ArrowUp', 0, -1],
    ['ArrowDown', 0, 1],
    ['ArrowLeft', -1, 0],
    ['ArrowRight', 1, 0],
  ];
  while (queue.length) {
    const cell = queue.shift();
    if (goal(cell.x, cell.y)) {
      const out = [];
      let cursor = key(cell.x, cell.y);
      while (prev.has(cursor)) {
        const entry = prev.get(cursor);
        out.push(entry.dir);
        cursor = entry.from;
      }
      return out.reverse();
    }
    for (const [dir, dx, dy] of dirs) {
      const nx = cell.x + dx;
      const ny = cell.y + dy;
      if (nx < 0 || ny < 0 || nx >= model.width || ny >= model.rows.length) continue;
      if (model.solid[ny]?.[nx] === true) continue;
      const nextKey = key(nx, ny);
      if (seen.has(nextKey)) continue;
      seen.add(nextKey);
      prev.set(nextKey, { from: key(cell.x, cell.y), dir });
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}
