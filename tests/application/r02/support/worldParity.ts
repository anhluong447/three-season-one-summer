import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadContent } from '@data/content/catalog';
import { HeadlessGame } from '@application/game/headlessGame';
import type { LegacySession } from './parity';
import { readContentFiles, createCatalog } from './parity';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

interface WorldLegacySession {
  readonly TS: LegacySession['TS'];
  enter(map: string, x: number, y: number, dir: string): void;
  frame(held: string | null): Record<string, unknown>[];
  location(): { map: string; x: number; y: number; dir: string };
  point(): [number, number];
  focus(): { kind: string; id: string } | null;
  fpPosition(): { x: number; z: number; yaw: number };
  dispose(): void;
}

const WORLD_EVENTS = ['arrived', 'transition', 'blocked', 'entered'];

/**
 * Legacy `World` loaded into the oracle's VM realm. Living, Collect, the
 * renderer, audio engine and input device are presentation-owned and stubbed;
 * the movement/collision/focus rules under test are the shipped source.
 */
export function createWorldLegacy(seed = 42, now = 1700000000000, view: 'grid' | 'fp' = 'grid'): WorldLegacySession {
  const oracle = require('../../../legacy/oracle.cjs') as {
    createLegacySession: (content: unknown, seed: number, clock: number) => LegacySession;
  };
  const session = oracle.createLegacySession(undefined, seed, now);
  const TS = session.TS;
  // Presentation-only collaborators. No rule is replaced.
  TS.Audio = {
    bgm: () => undefined,
    sfx: () => undefined,
    settings: { gfx: view === 'fp' ? '3d' : 'flat', view },
  };
  TS.Art = { look: () => ({}) };
  (TS as unknown as { Living: unknown }).Living = null;
  (TS as unknown as { Collect: unknown }).Collect = null;
  (TS as unknown as { FP: unknown }).FP = undefined;
  // The authored ambient NPCs are static fixtures here; scheduled ambient NPCs
  // are a presentation layer and would move between frames without a Living port.
  (TS as unknown as { NPCScheduleManager: unknown }).NPCScheduleManager = null;
  const realm = TS.Save.save.constructor as (body: string) => () => void;
  const source = fs.readFileSync(path.join(REPO_ROOT, 'js', 'game', 'World.js'), 'utf8');
  realm(`${source}\n//# sourceURL=js/game/World.js`)();
  if (view === 'fp') {
    // Pointer lock is the only browser API FirstPerson reaches for, and only for
    // the free-look hint cooldown; a fixed clock keeps the oracle deterministic.
    realm('performance = { now: function () { return 0; } };')();
    const fpSource = fs.readFileSync(path.join(REPO_ROOT, 'js', 'game', 'FirstPerson.js'), 'utf8');
    realm(`${fpSource}\n//# sourceURL=js/game/FirstPerson.js`)();
  }
  const World = (TS as unknown as { World: Record<string, unknown> }).World;
  const events: Record<string, unknown>[] = [];
  const emitter = World['events'] as { on(name: string, handler: (...args: unknown[]) => void): () => void };
  const unsubscribers = WORLD_EVENTS.map((name) =>
    emitter.on(name, (...args) => events.push({ type: name, args })),
  );
  session.dispatch({ type: 'newGame', name: 'World Oracle' });
  // Warm the slot-keyed ambient refresh once, then remove presentation NPCs.
  (World['update'] as (dt: number, input: unknown) => void).call(World, 0, null);
  (World['ambient'] as unknown[]).length = 0;
  events.length = 0;
  const enter = (map: string, x: number, y: number, dir: string): void => {
    (World['enter'] as (m: string, xx: number, yy: number, d: string) => void).call(World, map, x, y, dir);
    events.length = 0;
  };
  const frame = (held: string | null): Record<string, unknown>[] => {
    events.length = 0;
    (World['update'] as (dt: number, input: unknown) => void).call(
      World,
      0.05,
      held === null
        ? null
        : {
            heldDir: () => held,
            held: (direction: string) => direction === held,
            codes: {},
            padPrev: {},
          },
    );
    return events.splice(0);
  };
  return {
    TS,
    enter,
    frame,
    location: () => {
      const state = TS.GameState;
      return { map: state.location.map, x: state.location.x, y: state.location.y, dir: state.location.dir };
    },
    point: () => {
      const p = World['p'] as { x: number; y: number };
      return [p.x, p.y];
    },
    fpPosition: () => {
      const fp = (TS as unknown as { FP: { x: number; z: number; yaw: number } }).FP;
      return { x: fp.x, z: fp.z, yaw: fp.yaw };
    },
    focus: () => {
      const focus = (World['interact'] as () => Record<string, unknown> | null)();
      if (!focus) return null;
      if (focus['type'] === 'heroine') return { kind: 'heroine', id: String(focus['id']) };
      if (focus['type'] === 'npc') {
        const npc = focus['npc'] as { id?: string };
        return { kind: 'villager', id: String(npc?.id ?? '') };
      }
      const hotspot = focus['hs'] as { id?: string };
      return { kind: 'hotspot', id: String(hotspot?.id ?? '') };
    },
    dispose: () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
      session.dispose();
    },
  };
}

export function createWorldHeadless(seed = 42, now = 1700000000000): HeadlessGame {
  const game = new HeadlessGame(createCatalog(), { now: () => now });
  game.dispatch({ type: 'newGame', name: 'World Oracle', seed });
  return game;
}

export function newFocus(game: HeadlessGame): { kind: string; id: string } | null {
  const focus = game.engine.world.interact();
  if (focus === null) return null;
  if (focus.kind === 'hotspot') return { kind: 'hotspot', id: focus.hotspot.id };
  return { kind: focus.kind, id: focus.id };
}

export function legacySignals(events: Record<string, unknown>[]): string[] {
  return events.map((event) => String(event['type']));
}

export { loadContent, readContentFiles };
