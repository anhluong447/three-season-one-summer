/**
 * Runtime boundary between the application session and a concrete game engine.
 *
 * R01 ships one implementation: the legacy compatibility bridge that drives
 * `js/core/*`. The port is deliberately synchronous because legacy flow
 * settlement is synchronous; the session keeps command ordering without
 * turning every legacy method into a promise.
 */

import type { DialogueView } from '../../domain/game/types';
import type { MinigameView } from '../../domain/minigames/types';
import type {
  ApplicationEffect,
  CommandRejectionCode,
  GameCommand,
  GameEvent,
  GameStateData,
  GridLocation,
  InteractionMenu,
  SaveSlot,
  SessionPhase,
} from '../../domain/session/contracts';
import type { SaveListEntry } from '../save/saveStore';

export interface RuntimeSnapshot {
  readonly phase: SessionPhase;
  readonly state: GameStateData;
}

export interface RuntimeCommandOutcome {
  readonly accepted: boolean;
  /** Set when `accepted` is false; null when accepted. */
  readonly reason: CommandRejectionCode | null;
  /** Facts caused by this command, in emission order. */
  readonly events: readonly GameEvent[];
  /** Follow-up actions presentation must perform; they do not change state. */
  readonly effects: readonly ApplicationEffect[];
}

/**
 * Read-only view of transient flow state that is not part of the persistent
 * save shape: the active dialogue, the world model and a running minigame.
 * Views read this instead of receiving engine objects.
 */
export interface DialogueProjection {
  readonly dialogueId: string;
  /** Authored dialogue kind (`talk`, `intro`, `event`, …); null when absent. */
  readonly kind: string | null;
  readonly heroine: string | null;
  readonly nodeId: string | null;
  readonly view: DialogueView | null;
}

export type WorldFocusProjection =
  | { readonly kind: 'heroine'; readonly id: string }
  | { readonly kind: 'villager'; readonly id: string }
  | { readonly kind: 'hotspot'; readonly hotspotId: string };

/** A heroine or ambient villager currently placed on the authored map. */
export interface WorldActorProjection {
  readonly kind: 'heroine' | 'villager';
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

/** A collectible visible on the current map (condition already evaluated). */
export interface WorldCollectibleProjection {
  readonly id: string;
  readonly name: string;
  readonly set: string;
  readonly x: number;
  readonly y: number;
}

/** Authored activity with its live availability from the engine. */
export interface ActivityStatusProjection {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly reason: string | null;
}

export interface ShopItemProjection {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly price: number;
  readonly enabled: boolean;
  readonly reason: string | null;
}

export interface ShopProjection {
  readonly id: string;
  readonly name: string;
  readonly items: readonly ShopItemProjection[];
}

export interface AppointmentProjection {
  readonly promiseId: string;
  readonly heroineId: string;
  readonly title: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly reason: string | null;
}

/**
 * Read-only authored menus that are not attached to a world hotspot: the
 * phone/activity list, every shop's live stock and due appointments. Live
 * enabled/reason values come from the engine; presentation never recomputes
 * cost, stock or time rules.
 */
export interface MenusProjection {
  readonly activities: readonly ActivityStatusProjection[];
  readonly shops: readonly ShopProjection[];
  readonly appointments: readonly AppointmentProjection[];
}

/** Authored ending text resolved by the engine in the active language. */
export interface EndingProjection {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
}

/** Continuous first-person camera state; presentation-owned yaw/pitch. */
export interface FirstPersonProjection {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
}

export interface WorldProjection {
  readonly mapId: string | null;
  readonly location: GridLocation;
  readonly firstPerson: boolean;
  /** First-person camera when `firstPerson` is true; null in grid mode. */
  readonly fp: FirstPersonProjection | null;
  readonly frozen: boolean;
  readonly focus: WorldFocusProjection | null;
  /** Authored menu opened by the last accepted interaction; null when closed. */
  readonly menu: InteractionMenu | null;
  /** Heroines and ambient villagers placed on the current map. */
  readonly actors: readonly WorldActorProjection[];
  /** Collectibles currently pickable on the current map. */
  readonly collectibles: readonly WorldCollectibleProjection[];
  /** Authored `enter` event waiting for the world to become idle. */
  readonly pendingEvent: { readonly id: string; readonly heroine: string | null } | null;
}

export interface MinigameProjection {
  readonly game: string;
  readonly state: string;
  readonly finished: boolean;
  /** Frozen per-game read model; null before the machine exists. */
  readonly view: MinigameView | null;
}

export interface RuntimeProjection {
  readonly dialogue: DialogueProjection | null;
  readonly world: WorldProjection;
  readonly minigame: MinigameProjection | null;
  readonly menus: MenusProjection;
  readonly ending: EndingProjection | null;
}

export type RuntimeEventListener = (event: GameEvent) => void;
export type Unsubscribe = () => void;

/**
 * Contract for the injected runtime:
 *
 * - `dispatch` is synchronous and returns the outcome of exactly one command.
 *   A rejected command must not mutate state, consume randomness, write storage
 *   or emit events. Events and effects produced by a command travel in the
 *   returned outcome, never through `subscribe`, so the session observes one
 *   ordered record.
 * - `snapshot` returns the live authoritative state, or null before a game
 *   starts. The session copies it; the runtime keeps ownership.
 * - `projection`, when implemented, returns a fresh, deeply frozen view of
 *   transient flow state. It must never alias engine objects, so a consumer
 *   cannot mutate gameplay through it.
 * - `subscribe` observes out-of-band, non-mutating facts (for example a legacy
 *   subsystem notice). Persistent state changes must go through commands, and
 *   command facts must not be repeated through this channel.
 * - `dispose` releases listeners and timers; it is called once by the session
 *   and must tolerate later reads.
 *
 * One runtime belongs to one session. Do not share a runtime between sessions.
 */
export interface LegacyRuntime {
  snapshot(): RuntimeSnapshot | null;
  dispatch(command: GameCommand): RuntimeCommandOutcome;
  projection?(): RuntimeProjection | null;
  /** Read-only save-slot listing for the save/load and Continue surfaces. */
  listSaves?(): readonly SaveListEntry[];
  /** Newest playable save by `meta.savedAt`; null when no slot exists. */
  latestSave?(): SaveListEntry | null;
  /**
   * Portable save JSON for one slot (native bytes first, then the untouched
   * legacy copy); null for an empty or tombstoned slot. Read-only.
   */
  exportSave?(slot: SaveSlot): string | null;
  subscribe(listener: RuntimeEventListener): Unsubscribe;
  dispose(): void;
}
