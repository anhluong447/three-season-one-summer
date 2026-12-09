import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { LegacySession } from './parity';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

export interface CollectLegacy {
  readonly TS: LegacySession['TS'];
  pickup(id: string): void;
  visible(mapId: string): string[];
  dispose(): void;
}

/** The shipped Collect module in the oracle VM; UI toasts and audio are stubs. */
export function createCollectLegacy(seed = 42, now = 1700000000000): CollectLegacy {
  const oracle = require('../../../legacy/oracle.cjs') as {
    createLegacySession: (content: unknown, seed: number, clock: number) => LegacySession;
  };
  const session = oracle.createLegacySession(undefined, seed, now);
  const TS = session.TS;
  TS.Audio = { sfx: () => undefined } as unknown as LegacySession['TS']['Audio'];
  (TS as unknown as { UI: unknown }).UI = { toast: () => undefined };
  (TS as unknown as { FP: unknown }).FP = undefined;
  (TS as unknown as { World: unknown }).World = {};
  const realm = TS.Save.save.constructor as (body: string) => () => void;
  realm('globalThis.setTimeout = (fn) => fn();')();
  const source = fs.readFileSync(path.join(REPO_ROOT, 'js', 'game', 'Collect.js'), 'utf8');
  realm(`${source}\n//# sourceURL=js/game/Collect.js`)();
  session.dispatch({ type: 'newGame', name: 'Collect Oracle' });
  const Collect = (TS as unknown as { Collect: { visible(mapId: string): { id: string }[]; pickup(item: unknown): void; data(): { items: unknown[] } } }).Collect;
  return {
    TS,
    pickup: (id) => {
      const item = Collect.data().items.find((entry) => (entry as { id?: string }).id === id);
      if (item) Collect.pickup(item);
    },
    visible: (mapId) => Collect.visible(mapId).map((item) => item.id),
    dispose: () => session.dispose(),
  };
}
