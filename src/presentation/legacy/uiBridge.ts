/**
 * Legacy UI → MVI bridge.
 *
 * Legacy views keep their DOM and keyboard handling; every user action is
 * classified here and either read from the session snapshot or translated into
 * exactly one authoritative command. No view receives a mutable game object.
 *
 * Classes:
 *   READ         pure snapshot projection; never dispatches.
 *   COMMAND      translated into one session command (or one world/album input
 *                on the same engine writer).
 *   VISUAL_ONLY  presentation settings or local overlays; never touches state.
 *   DEFERRED     not migrated yet; refused instead of silently writing.
 */

import type { CommandResult, GameCommand, GameSnapshot, GridDirection as ContractDirection } from '../../domain/session/contracts';
import type { GameSession } from '../../application/session/createGame';

export type LegacyActionClass = 'READ' | 'COMMAND' | 'VISUAL_ONLY' | 'DEFERRED';

export interface LegacyActionSpec {
  readonly className: LegacyActionClass;
  readonly command?: string;
  readonly note?: string;
}

/**
 * Every direct legacy action audited in `docs/LEGACY_BRIDGE.md`. Commands are
 * named by the legacy function that used to write state.
 */
export const LEGACY_ACTIONS: Readonly<Record<string, LegacyActionSpec>> = Object.freeze({
  'title.newGame': { className: 'COMMAND', command: 'start' },
  'title.load': { className: 'COMMAND', command: 'load' },
  'title.toTitle': { className: 'DEFERRED', note: 'the command contract has no return-to-title; reload starts a fresh session' },
  'save.write': { className: 'COMMAND', command: 'save' },
  'save.load': { className: 'COMMAND', command: 'load' },
  'save.list': { className: 'READ' },
  'save.remove': { className: 'DEFERRED', note: 'slot deletion is a store operation outside the closed command contract' },
  'world.move': { className: 'COMMAND', command: 'world.frame' },
  'world.enter': { className: 'COMMAND', command: 'enter' },
  'world.interact': { className: 'COMMAND', command: 'interact' },
  'world.photo': { className: 'COMMAND', command: 'photo' },
  'album.remove': { className: 'COMMAND', command: 'album.remove' },
  'dialogue.advance': { className: 'COMMAND', command: 'advanceDialogue' },
  'dialogue.choose': { className: 'COMMAND', command: 'choose' },
  'dialogue.minigameResult': { className: 'COMMAND', command: 'minigameResult' },
  'talk.start': { className: 'COMMAND', command: 'talk' },
  'gift.give': { className: 'COMMAND', command: 'gift' },
  'outing.start': { className: 'COMMAND', command: 'outing' },
  'activity.start': { className: 'COMMAND', command: 'activity' },
  'shop.buy': { className: 'COMMAND', command: 'buy' },
  'rest.sleep': { className: 'COMMAND', command: 'rest' },
  'sleep.night': { className: 'COMMAND', command: 'sleep' },
  'collectible.pickup': { className: 'COMMAND', command: 'collectible' },
  'phone.open': { className: 'VISUAL_ONLY' },
  'phone.close': { className: 'VISUAL_ONLY' },
  'settings.lang': { className: 'VISUAL_ONLY' },
  'settings.audio': { className: 'VISUAL_ONLY' },
  'settings.gfx': { className: 'VISUAL_ONLY' },
  'hud.read': { className: 'READ' },
  'map.read': { className: 'READ' },
  'location-stamp.show': { className: 'VISUAL_ONLY' },
  'toast.show': { className: 'VISUAL_ONLY' },
});

export interface AlbumPort {
  remove(id: string): boolean;
}

export interface LegacyUiBridgeOptions {
  readonly session: GameSession;
  readonly album?: AlbumPort;
}

export interface BridgeResult {
  readonly className: LegacyActionClass;
  readonly dispatched: boolean;
  readonly result: CommandResult | null;
  readonly reason: string | null;
}

export interface LegacyViewState {
  readonly phase: GameSnapshot['phase'];
  readonly modal: boolean;
  readonly inputBlocked: boolean;
  readonly day: number | null;
  readonly slot: number | null;
  readonly mapId: string | null;
  readonly money: number | null;
  readonly dialogue: { readonly id: string | null; readonly kind: string | null } | null;
}

export interface LegacyUiBridge {
  viewState(): LegacyViewState;
  dispatch(action: string, payload?: Readonly<Record<string, unknown>>): BridgeResult;
  subscribe(listener: (snapshot: GameSnapshot | null) => void): () => void;
  /** Binds the single session subscription; idempotent. */
  connect(): void;
  dispose(): void;
  readonly disposed: boolean;
}

function stringOf(payload: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' ? value : null;
}

function numberOf(payload: Readonly<Record<string, unknown>>, key: string): number | null {
  const value = payload[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function slotOf(payload: Readonly<Record<string, unknown>>): 'auto' | 1 | 2 | 3 | null {
  const value = payload['slot'];
  if (value === 'auto' || value === 1 || value === 2 || value === 3) return value;
  return null;
}

function directionOf(value: unknown): ContractDirection | null {
  return value === 'up' || value === 'down' || value === 'left' || value === 'right' ? value : null;
}

const PHASE_INPUT_ALLOWED = new Set(['exploration']);

export function createLegacyUiBridge(options: LegacyUiBridgeOptions): LegacyUiBridge {
  const { session, album } = options;
  const listeners = new Set<(snapshot: GameSnapshot | null) => void>();
  let disposed = false;
  let connected = false;
  let unsubscribeSession: (() => void) | null = null;

  const viewState = (): LegacyViewState => {
    const snapshot = session.getSnapshot();
    const phase = snapshot?.phase ?? 'title';
    return {
      phase,
      modal: phase === 'dialogue' || phase === 'minigame' || phase === 'ending',
      inputBlocked: !PHASE_INPUT_ALLOWED.has(phase),
      day: snapshot?.day ?? null,
      slot: snapshot?.slot ?? null,
      mapId: snapshot?.location.map ?? null,
      money: snapshot?.money ?? null,
      dialogue: phase === 'dialogue' ? { id: null, kind: null } : null,
    };
  };

  const refuse = (className: LegacyActionClass, reason: string): BridgeResult => ({
    className,
    dispatched: false,
    result: null,
    reason,
  });

  const commandFor = (action: string, payload: Readonly<Record<string, unknown>>): GameCommand | null => {
    switch (action) {
      case 'title.newGame':
        return { type: 'start', playerName: stringOf(payload, 'name') ?? 'Alex', seed: numberOf(payload, 'seed') ?? 0 };
      case 'title.load':
      case 'save.load': {
        const slot = slotOf(payload);
        return slot === null ? null : { type: 'load', slot };
      }
      case 'save.write': {
        const slot = slotOf(payload);
        return slot === null ? null : { type: 'save', slot };
      }
      case 'world.enter': {
        const mapId = stringOf(payload, 'mapId');
        const spawn = stringOf(payload, 'spawn');
        return mapId === null || spawn === null ? null : { type: 'enter', mapId, spawn };
      }
      case 'world.interact': {
        const hotspotId = stringOf(payload, 'hotspotId');
        return hotspotId === null ? null : { type: 'interact', target: { kind: 'hotspot', hotspotId } };
      }
      case 'world.photo':
        return { type: 'photo' };
      case 'dialogue.advance':
        return { type: 'advanceDialogue' };
      case 'dialogue.choose': {
        const index = numberOf(payload, 'index');
        return index === null ? null : { type: 'choose', optionIndex: index };
      }
      case 'dialogue.minigameResult': {
        const tier = numberOf(payload, 'tier');
        if (tier !== 0 && tier !== 1 && tier !== 2) return null;
        return { type: 'minigameResult', tier };
      }
      case 'talk.start': {
        const heroineId = stringOf(payload, 'heroineId');
        return heroineId === null ? null : { type: 'talk', heroineId };
      }
      case 'gift.give': {
        const heroineId = stringOf(payload, 'heroineId');
        const itemId = stringOf(payload, 'itemId');
        return heroineId === null || itemId === null ? null : { type: 'gift', heroineId, itemId };
      }
      case 'outing.start': {
        const heroineId = stringOf(payload, 'heroineId');
        const outingId = stringOf(payload, 'outingId');
        return heroineId === null || outingId === null ? null : { type: 'outing', heroineId, outingId };
      }
      case 'activity.start': {
        const activityId = stringOf(payload, 'activityId');
        return activityId === null ? null : { type: 'activity', activityId };
      }
      case 'shop.buy': {
        const shopId = stringOf(payload, 'shopId');
        const itemId = stringOf(payload, 'itemId');
        return shopId === null || itemId === null ? null : { type: 'buy', shopId, itemId };
      }
      case 'rest.sleep':
        return { type: 'rest' };
      case 'sleep.night':
        return { type: 'sleep' };
      case 'collectible.pickup': {
        const collectibleId = stringOf(payload, 'collectibleId');
        return collectibleId === null ? null : { type: 'collectible', collectibleId };
      }
      default:
        return null;
    }
  };

  const dispatch = (action: string, payload: Readonly<Record<string, unknown>> = {}): BridgeResult => {
    if (disposed) return refuse('DEFERRED', 'disposed');
    const spec = LEGACY_ACTIONS[action];
    if (spec === undefined) return refuse('DEFERRED', 'unknown-action');
    if (spec.className === 'READ' || spec.className === 'VISUAL_ONLY') {
      return { className: spec.className, dispatched: false, result: null, reason: null };
    }
    if (spec.className === 'DEFERRED') {
      return refuse('DEFERRED', spec.note ?? 'not-migrated');
    }
    if (action === 'world.move') {
      if (viewState().inputBlocked) return refuse('COMMAND', 'modal');
      const move: GameCommand = {
        type: 'move',
        dt: numberOf(payload, 'dt') ?? 0.05,
        direction: directionOf(payload['dir']),
      };
      const result = session.dispatch(move);
      return { className: 'COMMAND', dispatched: true, result, reason: result.reason };
    }
    if (action === 'album.remove') {
      if (album === undefined) return refuse('COMMAND', 'no-album-port');
      const id = stringOf(payload, 'id');
      if (id === null) return refuse('COMMAND', 'invalid-payload');
      return album.remove(id)
        ? { className: 'COMMAND', dispatched: true, result: null, reason: null }
        : refuse('COMMAND', 'unknown-photo');
    }
    const command = commandFor(action, payload);
    if (command === null) return refuse('COMMAND', 'invalid-payload');
    const result = session.dispatch(command);
    return { className: 'COMMAND', dispatched: true, result, reason: result.reason };
  };

  const connect = (): void => {
    if (disposed || connected) return;
    connected = true;
    unsubscribeSession = session.subscribe((update) => {
      for (const listener of Array.from(listeners)) {
        try {
          listener(update.snapshot);
        } catch {
          // A legacy view throwing must not stop command dispatch.
        }
      }
    });
  };

  return {
    viewState,
    dispatch,
    connect,
    subscribe(listener) {
      if (disposed) return () => undefined;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (unsubscribeSession !== null) {
        try {
          unsubscribeSession();
        } catch {
          // Ignore unsubscribe failures; the session is being torn down.
        }
        unsubscribeSession = null;
      }
      listeners.clear();
      connected = false;
    },
    get disposed() {
      return disposed;
    },
  };
}
