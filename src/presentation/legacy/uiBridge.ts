/**
 * Legacy UI → MVI bridge.
 *
 * Legacy views keep their DOM and keyboard handling; every user action is
 * classified here and either read from the session snapshot/projection or
 * translated into exactly one authoritative command. No view receives a mutable
 * game object.
 *
 * Classes:
 *   READ         pure snapshot/projection read; never dispatches.
 *   COMMAND      translated into one session command.
 *   VISUAL_ONLY  presentation settings or local overlays; never touches state.
 *   DEFERRED     not migrated yet; refused instead of silently writing.
 */

import type {
  CommandResult,
  GameCommand,
  GameSnapshot,
  GridDirection as ContractDirection,
  InteractionMenu,
  InteractionTarget,
} from '../../domain/session/contracts';
import type { GameSession } from '../../application/session/createGame';
import type { SaveListEntry } from '../../application/save/saveStore';
import type {
  DialogueProjection,
  MinigameProjection,
  WorldProjection,
} from '../../application/ports/runtime';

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
  'title.continue': { className: 'COMMAND', command: 'continueGame' },
  'title.toTitle': { className: 'COMMAND', command: 'returnToTitle' },
  'save.write': { className: 'COMMAND', command: 'save' },
  'save.load': { className: 'COMMAND', command: 'load' },
  'save.list': { className: 'READ' },
  'save.remove': { className: 'DEFERRED', note: 'slot deletion is a store operation outside the closed command contract' },
  'world.move': { className: 'COMMAND', command: 'move' },
  'world.fpMove': { className: 'COMMAND', command: 'moveFirstPerson' },
  'world.fpMode': { className: 'COMMAND', command: 'setFirstPerson' },
  'world.enter': { className: 'COMMAND', command: 'enter' },
  'world.interact': { className: 'COMMAND', command: 'interact' },
  'world.appointment': { className: 'COMMAND', command: 'attendAppointment' },
  'world.photo': { className: 'COMMAND', command: 'photo' },
  'album.remove': { className: 'COMMAND', command: 'removePhoto' },
  'dialogue.advance': { className: 'COMMAND', command: 'advanceDialogue' },
  'dialogue.choose': { className: 'COMMAND', command: 'choose' },
  'dialogue.minigameResult': {
    className: 'DEFERRED',
    note: 'tier derives from the native machine; there is no arbitrary-tier command',
  },
  'minigame.press': { className: 'COMMAND', command: 'minigameInput' },
  'minigame.tick': { className: 'COMMAND', command: 'minigameTick' },
  'minigame.skip': { className: 'COMMAND', command: 'minigameSkip' },
  'talk.start': { className: 'COMMAND', command: 'talk' },
  'event.start': { className: 'COMMAND', command: 'event' },
  'villager.chat': { className: 'COMMAND', command: 'npcChat' },
  'villager.gift': { className: 'COMMAND', command: 'npcGift' },
  'villager.favor': { className: 'COMMAND', command: 'npcFavor' },
  'villager.gossip': { className: 'COMMAND', command: 'npcGossip' },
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

export interface LegacyUiBridgeOptions {
  readonly session: GameSession;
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
  readonly dialogue: DialogueProjection | null;
  readonly minigame: MinigameProjection | null;
  readonly world: WorldProjection | null;
  /** Authored menu opened by the last accepted interaction; null when closed. */
  readonly menu: InteractionMenu | null;
}

export interface LegacyUiBridge {
  viewState(): LegacyViewState;
  /** Read-only save-slot listing (`save.list`). */
  saveList(): readonly SaveListEntry[];
  dispatch(action: string, payload?: Readonly<Record<string, unknown>>): BridgeResult;
  subscribe(listener: (snapshot: GameSnapshot | null) => void): () => void;
  /** Binds the single session subscription; idempotent. */
  connect(): void;
  dispose(): void;
  readonly disposed: boolean;
}

function stringOf(payload: Readonly<Record<string, unknown>>, key: string): string | null {
  const value = payload[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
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

/** A supplied first-person flag must be boolean or absent; never coerced. */
function flagOf(payload: Readonly<Record<string, unknown>>, key: string): boolean | null {
  const value = payload[key];
  if (value === undefined) return false;
  return typeof value === 'boolean' ? value : null;
}

function isPayload(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * `world.interact` names the entity under the crosshair: an adjacent heroine,
 * an ambient villager or a hotspot. Without a kind the legacy payload is a
 * hotspot.
 */
function interactionOf(payload: Readonly<Record<string, unknown>>): InteractionTarget | null {
  const kind = payload['kind'];
  if (kind === 'heroine') {
    const heroineId = stringOf(payload, 'heroineId');
    return heroineId === null ? null : { kind: 'heroine', heroineId };
  }
  if (kind === 'villager') {
    const villagerId = stringOf(payload, 'villagerId');
    return villagerId === null ? null : { kind: 'villager', villagerId };
  }
  if (kind !== undefined && kind !== 'hotspot') return null;
  const hotspotId = stringOf(payload, 'hotspotId');
  return hotspotId === null ? null : { kind: 'hotspot', hotspotId };
}

const PHASE_INPUT_ALLOWED = new Set(['exploration']);

export function createLegacyUiBridge(options: LegacyUiBridgeOptions): LegacyUiBridge {
  const { session } = options;
  const listeners = new Set<(snapshot: GameSnapshot | null) => void>();
  let disposed = false;
  let connected = false;
  let unsubscribeSession: (() => void) | null = null;

  const viewState = (): LegacyViewState => {
    const snapshot = session.getSnapshot();
    const projection = session.projection();
    const phase = snapshot?.phase ?? 'title';
    return {
      phase,
      modal: phase === 'dialogue' || phase === 'minigame' || phase === 'ending',
      inputBlocked: !PHASE_INPUT_ALLOWED.has(phase),
      day: snapshot?.day ?? null,
      slot: snapshot?.slot ?? null,
      mapId: snapshot?.location.map ?? projection?.world.mapId ?? null,
      money: snapshot?.money ?? null,
      dialogue: projection?.dialogue ?? null,
      minigame: projection?.minigame ?? null,
      world: projection?.world ?? null,
      menu: projection?.world.menu ?? null,
    };
  };

  const refuse = (className: LegacyActionClass, reason: string): BridgeResult => ({
    className,
    dispatched: false,
    result: null,
    reason,
  });

  const commandFor = (
    action: string,
    payload: Readonly<Record<string, unknown>>,
  ): GameCommand | null => {
    switch (action) {
      case 'title.newGame':
        return {
          type: 'start',
          playerName: stringOf(payload, 'name') ?? 'Alex',
          seed: numberOf(payload, 'seed') ?? 0,
        };
      case 'title.load':
      case 'save.load': {
        const slot = slotOf(payload);
        return slot === null ? null : { type: 'load', slot };
      }
      case 'title.continue':
        return { type: 'continueGame' };
      case 'title.toTitle':
        return { type: 'returnToTitle' };
      case 'world.fpMove': {
        const dt = numberOf(payload, 'dt');
        if (dt === null || dt < 0) return null;
        const forward = flagOf(payload, 'forward');
        const backward = flagOf(payload, 'backward');
        const strafeLeft = flagOf(payload, 'strafeLeft');
        const strafeRight = flagOf(payload, 'strafeRight');
        const run = flagOf(payload, 'run');
        const yawDelta = numberOf(payload, 'yawDelta') ?? 0;
        if (
          forward === null ||
          backward === null ||
          strafeLeft === null ||
          strafeRight === null ||
          run === null
        ) {
          return null;
        }
        return {
          type: 'moveFirstPerson',
          dt,
          forward,
          backward,
          strafeLeft,
          strafeRight,
          run,
          yawDelta,
        };
      }
      case 'world.fpMode': {
        const active = flagOf(payload, 'active');
        return active === null ? null : { type: 'setFirstPerson', active };
      }
      case 'world.appointment': {
        const promiseId = stringOf(payload, 'promiseId') ?? stringOf(payload, 'id');
        return promiseId === null ? null : { type: 'attendAppointment', promiseId };
      }
      case 'save.write': {
        const slot = slotOf(payload);
        return slot === null ? null : { type: 'save', slot };
      }
      case 'world.enter': {
        const mapId = stringOf(payload, 'mapId');
        if (mapId === null) return null;
        return { type: 'enter', mapId, spawn: stringOf(payload, 'spawn') ?? 'default' };
      }
      case 'world.interact': {
        const target = interactionOf(payload);
        return target === null ? null : { type: 'interact', target };
      }
      case 'world.photo':
        return { type: 'photo' };
      case 'album.remove': {
        const photoId = stringOf(payload, 'id') ?? stringOf(payload, 'photoId');
        return photoId === null ? null : { type: 'removePhoto', photoId };
      }
      case 'dialogue.advance':
        return { type: 'advanceDialogue' };
      case 'dialogue.choose': {
        const index = numberOf(payload, 'index');
        return index === null ? null : { type: 'choose', optionIndex: index };
      }
      case 'dialogue.minigameResult':
        // The native machine owns the tier; presentation cannot submit one.
        return null;
      case 'minigame.press': {
        const value = numberOf(payload, 'value');
        const at = numberOf(payload, 'at');
        return {
          type: 'minigameInput',
          ...(value === null ? {} : { value }),
          ...(at === null ? {} : { at }),
        };
      }
      case 'minigame.tick':
        return { type: 'minigameTick', dt: numberOf(payload, 'dt') ?? 0.05 };
      case 'minigame.skip':
        return { type: 'minigameSkip' };
      case 'talk.start': {
        const heroineId = stringOf(payload, 'heroineId');
        return heroineId === null ? null : { type: 'talk', heroineId };
      }
      case 'event.start': {
        const heroineId = stringOf(payload, 'heroineId');
        const eventId = stringOf(payload, 'eventId');
        return heroineId === null || eventId === null ? null : { type: 'event', heroineId, eventId };
      }
      case 'villager.chat': {
        const villagerId = stringOf(payload, 'villagerId');
        return villagerId === null ? null : { type: 'npcChat', villagerId };
      }
      case 'villager.gift': {
        const villagerId = stringOf(payload, 'villagerId');
        const itemId = stringOf(payload, 'itemId');
        return villagerId === null || itemId === null
          ? null
          : { type: 'npcGift', villagerId, itemId };
      }
      case 'villager.favor': {
        const villagerId = stringOf(payload, 'villagerId');
        const action =
          payload['action'] === 'deliver' ? 'deliver' : payload['action'] === 'ask' ? 'ask' : null;
        return villagerId === null || action === null
          ? null
          : { type: 'npcFavor', villagerId, action };
      }
      case 'villager.gossip': {
        const villagerId = stringOf(payload, 'villagerId');
        return villagerId === null ? null : { type: 'npcGossip', villagerId };
      }
      case 'gift.give': {
        const heroineId = stringOf(payload, 'heroineId');
        const itemId = stringOf(payload, 'itemId');
        return heroineId === null || itemId === null ? null : { type: 'gift', heroineId, itemId };
      }
      case 'outing.start': {
        const heroineId = stringOf(payload, 'heroineId');
        const outingId = stringOf(payload, 'outingId');
        return heroineId === null || outingId === null
          ? null
          : { type: 'outing', heroineId, outingId };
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
    // A malformed payload must be refused before any field is dereferenced.
    if (!isPayload(payload)) return refuse('COMMAND', 'invalid-payload');
    if (action === 'world.move' || action === 'world.fpMove') {
      if (viewState().inputBlocked) return refuse('COMMAND', 'modal');
    }
    if (action === 'world.move') {
      const result = session.dispatch({
        type: 'move',
        dt: numberOf(payload, 'dt') ?? 0.05,
        direction: directionOf(payload['dir']),
      });
      return { className: 'COMMAND', dispatched: true, result, reason: result.reason };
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
    saveList: () => (disposed ? Object.freeze([]) : session.saveList()),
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
