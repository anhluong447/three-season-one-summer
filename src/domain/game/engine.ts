/**
 * Headless gameplay engine: content + rules + flow orchestration.
 *
 * This is the single writer for the migrated slices. It contains no DOM, no
 * timers and no storage; the application layer injects the clock and drains
 * cues (audio/screen signals kept as plain data).
 */

import type {
  ActivityRecord,
  CharacterRecord,
  ContentCatalog,
  DialogueNode,
  EndingRecord,
  EventRecord,
  MapRecord,
  OutingRecord,
  VillagerRecord,
} from '../content/types';
import type { GameHost, SocialHost } from './host';
import type { DialogueHost, InlineLine } from '../dialogue/dialogue';
import type { EventHost } from '../events/events';
import type { ScheduleHost } from '../events/schedule';
import type { EndingHost } from '../events/endings';
import type { NpcLocation } from '../events/schedule';
import type { GridDirection } from '../world/coordinates';
import type {
  CommandOutcome,
  DialogueOptions,
  DialogueView,
  EffectContext,
  GameCue,
  JournalInput,
  PendingState,
  SettlementStep,
} from './types';
import type { FlagValue } from '../session/state';

import { GameState } from '../session/state';
import { EffectRunner } from '../rules/effects';
import { checkCondition } from '../rules/conditions';
import { AffectionService } from '../relationship/affection';
import { RelationshipService } from '../relationship/relationship';
import { MemoryService } from '../relationship/memory';
import { PromiseService } from '../relationship/promise';
import { RivalService } from '../relationship/rival';
import { RumorService } from '../relationship/rumor';
import { DialogueMachine } from '../dialogue/dialogue';
import { EventEngine } from '../events/events';
import { evaluateEnding as selectEnding, getEnding, endingParagraphs } from '../events/endings';
import {
  getNpcSchedule,
  getActiveNpcsForMap,
  isPresent,
  presentHeroines,
  recordSightings,
  refreshNpcs,
  resolvePlace,
} from '../events/schedule';
import { cap, clamp, fnv1a, fmt, stableStringify } from '../shared/util';
import { GridWorld, type WorldSignal } from '../world/gridWorld';
import {
  CollectService,
  photoSubject,
  recordPhoto,
  removePhoto,
  type CollectionState,
} from '../world/collect';
import { createMinigame, type MinigameMachine, type MinigameResult } from '../minigames';

export interface EngineOptions {
  readonly now?: () => number;
  readonly autosave?: () => boolean;
  /** Album capture port; null means the camera is unavailable. */
  readonly capture?: () => string | null;
  /** Minigame random source; presentation injects `Math.random`. */
  readonly random?: () => number;
}

export interface EngineEventRecord {
  readonly type: string;
  readonly payload: unknown;
}

const HARDCODED_HEROINES = ['mira', 'yuki', 'rin'];

export class GameEngine
  implements GameHost, DialogueHost, EventHost, ScheduleHost, EndingHost
{
  readonly catalog: ContentCatalog;
  readonly state: GameState;
  readonly warnings: string[] = [];
  readonly cues: GameCue[] = [];
  readonly traceEvents: EngineEventRecord[] = [];
  readonly affection: AffectionService;
  readonly relationship: RelationshipService;
  readonly memory: MemoryService;
  readonly promise: PromiseService;
  readonly rumor: RumorService;
  readonly rival: RivalService;
  readonly effects: EffectRunner;
  readonly dialogue: DialogueMachine;
  readonly events: EventEngine;

  pending: PendingState = { slots: 0, goto: null, ending: null };
  lastSettle: SettlementStep[] = [];
  lastAutosaveOk: boolean | null = null;
  locations: Record<string, NpcLocation> = {};
  readonly world: GridWorld;
  readonly collect: CollectService;
  minigame: MinigameMachine | null = null;
  lastMinigameResult: MinigameResult | null = null;
  firstPerson = false;

  private readonly autosave?: () => boolean;
  private readonly capture?: () => string | null;
  private readonly random: () => number;
  private readonly now: () => number;

  constructor(catalog: ContentCatalog, options: EngineOptions = {}) {
    this.catalog = catalog;
    const now = options.now ?? (() => 0);
    this.now = now;
    this.random = options.random ?? (() => 0.5);
    if (options.autosave) this.autosave = options.autosave;
    this.state = new GameState(catalog.config, catalog.heroineIds, now);
    if (options.capture) this.capture = options.capture;
    this.collect = new CollectService(catalog.collectibles);
    this.world = new GridWorld({
      readMap: (mapId) => this.catalog.maps[mapId],
      checkCondition: (condition) => checkCondition(condition, this),
      isHotspotVisible: (hotspot) => this.hotspotVisible(hotspot),
      blockedText: (transition) =>
        this.catalog.localization.get((transition._k ?? '') + '.blocked', transition.blocked ?? ''),
      warn: (message) => this.warn(message),
    });
    this.affection = new AffectionService(this);
    this.relationship = new RelationshipService(this);
    this.memory = new MemoryService(this);
    this.promise = new PromiseService(this);
    this.rumor = new RumorService(this);
    this.rival = new RivalService(this);
    this.effects = new EffectRunner(this);
    this.dialogue = new DialogueMachine(this);
    this.events = new EventEngine(this);
  }

  // ------------------------------------------------------------------ host
  warn(message: string): void {
    this.warnings.push(String(message));
  }

  emit(type: string, payload?: unknown): void {
    this.traceEvents.push({ type, payload });
    if (type === 'end') this.onDialogueEnd(payload);
  }

  cue(cue: GameCue): void {
    this.cues.push(cue);
  }

  drainCues(): GameCue[] {
    return this.cues.splice(0);
  }

  checkCondition(condition: unknown): boolean {
    return checkCondition(condition, this);
  }

  resolve(path: string): unknown {
    const parts = path.split('.');
    const state = this.state;
    switch (parts[0]) {
      case 'day':
        return state.day;
      case 'slot':
        return state.slotName();
      case 'slotIndex':
        return state.slot;
      case 'weekday':
        return state.weekday();
      case 'weather':
        return state.weather();
      case 'money':
        return state.money;
      case 'loc':
        return state.location.map;
      case 'aff':
        return state.affection[parts[1] ?? ''] || 0;
      case 'stage':
        return this.affection.stage(parts[1] ?? '');
      case 'hearts':
        return this.affection.hearts(parts[1] ?? '');
      case 'stat':
        return state.stats[(parts[1] ?? '') as 'charm'] || 0;
      case 'flag': {
        const value = state.flags[parts[1] ?? ''];
        return value === undefined ? false : value;
      }
      case 'item':
        return state.inventory[parts[1] ?? ''] || 0;
      case 'ev':
        return state.eventLog[parts[1] ?? '']?.count || 0;
      case 'seen':
        return state.seen[parts[1] ?? ''] || 0;
      case 'talks':
        return state.talkCount[parts[1] ?? ''] || 0;
      case 'present':
        return this.isPresent(parts[1] ?? '') ? 1 : 0;
      case 'affTotal':
        return this.catalog.heroineIds.reduce((sum, heroine) => sum + (state.affection[heroine] || 0), 0);
      case 'affMax':
        return this.catalog.heroineIds.reduce(
          (best, heroine) => Math.max(best, state.affection[heroine] || 0),
          0,
        );
      case 'friendsCount':
        return this.catalog.heroineIds.filter((heroine) => this.affection.stage(heroine) >= 2).length;
      case 'heartsTotal':
        return this.catalog.heroineIds.reduce((sum, heroine) => sum + this.affection.hearts(heroine), 0);
      case 'rel': {
        const heroine = parts[1];
        const field = parts[2];
        if (!heroine || !field) return 0;
        const relationship = this.relationship.get(heroine);
        if (field === 'status') return relationship.status;
        if (field === 'has_scar') return this.relationship.hasScar(heroine, parts[3]);
        const value = relationship[field];
        return value !== undefined ? value : 0;
      }
      case 'rival': {
        const heroine = parts[1];
        const field = parts[2];
        if (!heroine || !field) return 0;
        const value = this.rival.get(heroine)[field];
        return value !== undefined ? value : 0;
      }
      case 'promise': {
        if (parts[1] === 'has_conflict') {
          return this.promise.list('accepted').some((entry) => entry.hasConflict);
        }
        const record = this.promise.get(parts[1] ?? '');
        const field = parts[2] || 'status';
        if (!record) return field === 'status' ? 'none' : null;
        const value = record[field];
        return value !== undefined ? value : null;
      }
      case 'rumor': {
        const ledger = this.rumor.get();
        const rumorId = parts[1] ?? '';
        const field = parts[2];
        const rumor = ledger.active.find((entry) => entry.id === rumorId || entry.templateId === rumorId);
        if (!rumor) {
          if (field === 'known_by_player') return ledger.knownByPlayer.indexOf(rumorId) >= 0;
          return field === 'active' ? false : null;
        }
        if (field === 'active') return !rumor.resolved;
        if (field === 'heard_by') return rumor.heardBy.indexOf(parts[3] ?? '') >= 0;
        if (field === 'believed_by') return rumor.believedBy.indexOf(parts[3] ?? '') >= 0;
        if (field === 'known_by_player') {
          return (
            ledger.knownByPlayer.indexOf(rumor.id) >= 0 ||
            ledger.knownByPlayer.indexOf(rumor.templateId) >= 0 ||
            ledger.knownByPlayer.indexOf(rumorId) >= 0
          );
        }
        const value = rumor[field ?? ''];
        return value !== undefined ? value : null;
      }
      case 'memory':
        return this.memory.has(parts[1] ?? '');
      case 'scar': {
        const heroine = parts[1] ?? '';
        const scarId = parts[2] ?? '';
        const field = parts[3] || 'repaired';
        const scar = this.memory.getScar(heroine, scarId);
        if (!scar) return field === 'has' ? false : null;
        if (field === 'has') return !scar.repaired;
        if (field === 'repaired') return !!scar.repaired;
        if (field === 'step') return scar.repairStepIndex;
        const value = scar[field];
        return value !== undefined ? value : null;
      }
    }
    return undefined;
  }

  // ------------------------------------------------------------- state writes
  setFlag(name: string, value?: FlagValue): void {
    const actual = value === undefined ? true : value;
    this.state.flags[name] = actual;
    if (name.startsWith('romance_') && actual) {
      const heroine = name.slice(8);
      if (this.state.flag('committed')) {
        this.relationship.transition(heroine, 'dating', 'flag_romance_committed');
        this.relationship.apply(heroine, { trust: 30, security: 30 }, 'confession');
      }
    } else if (name === 'committed' && actual) {
      for (const heroine of HARDCODED_HEROINES) {
        if (this.state.flag('romance_' + heroine)) {
          this.relationship.transition(heroine, 'dating', 'flag_romance_committed');
          this.relationship.apply(heroine, { trust: 30, security: 30 }, 'confession');
        }
      }
    } else if (name.startsWith('lost_') && actual) {
      const heroine = name.slice(5);
      this.relationship.transition(heroine, 'lost', 'flag_lost');
      this.rival.setPhase(heroine, 'won', 'flag_lost');
    }
  }

  clearFlag(name: string): void {
    delete this.state.flags[name];
  }

  incFlag(name: string, amount = 1): void {
    this.state.flags[name] = (Number(this.state.flags[name]) || 0) + amount;
  }

  addMoney(amount: number): void {
    const before = this.state.money;
    this.state.money = Math.max(0, this.state.money + amount);
    if (this.state.money !== before) {
      this.emit('toast', { kind: 'money', amount: this.state.money - before });
    }
  }

  addStat(name: string, amount: number): void {
    if ((['charm', 'intellect', 'fitness'] as readonly string[]).indexOf(name) < 0) {
      this.warn('unknown stat ' + name);
      return;
    }
    const cap = this.catalog.config.statCap || 10;
    const before = this.state.stats[name as 'charm'] || 0;
    this.state.stats[name as 'charm'] = clamp(before + amount, 0, cap);
    if (this.state.stats[name as 'charm'] !== before) {
      this.emit('toast', {
        kind: 'stat',
        stat: name,
        amount: this.state.stats[name as 'charm']! - before,
      });
    }
  }

  addItem(id: string, amount = 1): void {
    if (!this.catalog.items[id]) {
      this.warn('give: unknown item ' + id);
      return;
    }
    this.state.inventory[id] = (this.state.inventory[id] || 0) + amount;
    if ((this.state.inventory[id] ?? 0) <= 0) delete this.state.inventory[id];
    this.emit('toast', { kind: 'item', item: id, amount });
  }

  removeItem(id: string, amount = 1): boolean {
    if ((this.state.inventory[id] || 0) < amount) return false;
    this.state.inventory[id] = (this.state.inventory[id] ?? 0) - amount;
    if ((this.state.inventory[id] ?? 0) <= 0) delete this.state.inventory[id];
    return true;
  }

  addJournal(entry: JournalInput): void {
    if (entry.key && this.state.journal.some((existing) => existing.key === entry.key)) return;
    this.state.journal.push({
      key: entry.key ?? null,
      day: entry.day !== undefined ? entry.day : this.state.day,
      slot: entry.slot !== undefined ? entry.slot : this.state.slot,
      type: entry.type ?? null,
      title: entry.title,
      text: entry.text,
    });
    this.emit('toast', { kind: 'journal', title: entry.title });
  }

  runEffects(list: readonly string[] | string | undefined, ctx?: EffectContext): void {
    this.effects.run(list, ctx);
  }

  recordMeaningfulContact(heroine: string, kind: string, day?: number, slot?: number): void {
    if (!heroine) return;
    const actualDay = day !== undefined ? day : this.state.day;
    const actualSlot = slot !== undefined ? slot : this.state.slot;
    this.rival.recordMeaningfulContact(heroine, kind, actualDay, actualSlot);
    this.relationship.recordContact(heroine, { kind, day: actualDay, slot: actualSlot });
  }

  // ------------------------------------------------------------- flow basics
  newGame(name?: string, seed?: number): void {
    const startMap = this.catalog.config.startMap || 'home';
    const spawn = this.catalog.maps[startMap]?.spawns?.['start'];
    this.state.newGame(name, seed, spawn);
    this.pending = { slots: 0, goto: null, ending: null };
    this.lastSettle = [];
    this.minigame = null;
    this.lastMinigameResult = null;
    this.refreshNpcs();
    this.world.freeze(false);
    const location = this.state.location;
    this.world.enter(location.map, location.x, location.y, this.directionOf(location.dir));
    this.syncWorldOccupants();
    this.emit('reset');
  }

  startGame(name?: string): CommandOutcome {
    this.newGame(name);
    for (const key of ['arrival', 'tip_gifts', 'tip_time']) this.runEffects('journal ' + key);
    this.enterGame();
    this.cue({ type: 'audio.bgm', key: 'bgm_home' });
    const lines: InlineLine[] = [1, 2, 3, 4]
      .map((index) => ({
        speaker: 'narrator',
        text: fmt(this.catalog.localization.get('ui.intro.' + index, ''), { player: this.state.playerName }),
      }))
      .filter((line) => line.text.length > 0);
    this.cue({ type: 'world.freeze', frozen: true });
    const started = this.dialogue.startInline(lines, { kind: 'intro', slotCost: 0, bg: 'home' });
    return started ? { accepted: true } : { accepted: false, reason: 'dialogue-busy' };
  }

  private enterGame(): void {
    this.cue({ type: 'ui.popAll' });
    this.cue({ type: 'ui.showHUD', visible: true });
    const location = this.state.location;
    this.cue({ type: 'world.freeze', frozen: false });
    this.cue({ type: 'world.enter', map: location.map, x: location.x, y: location.y, dir: location.dir });
    this.world.freeze(false);
    this.world.enter(location.map, location.x, location.y, this.directionOf(location.dir));
    this.syncWorldOccupants();
    this.recordSightings();
  }

  resetPending(): void {
    this.pending = { slots: 0, goto: null, ending: null };
  }

  // --------------------------------------------------------------- world core
  private directionOf(value: string): GridDirection {
    return value === 'up' || value === 'left' || value === 'right' ? value : 'down';
  }

  /** Mirror the live schedule and authored ambient NPCs into the world model. */
  syncWorldOccupants(): void {
    const mapId = this.world.mapId ?? this.state.location.map;
    const heroines = this.catalog.heroineIds
      .filter((heroine) => this.locations[heroine]?.map === mapId)
      .map((heroine) => {
        const location = this.locations[heroine] as NpcLocation;
        return { id: heroine, x: location.x, y: location.y };
      });
    const ambient = (this.catalog.maps[mapId]?.ambient ?? [])
      .filter((npc) => typeof npc.x === 'number' && typeof npc.y === 'number')
      .map((npc) => ({ id: npc.id, x: npc.x ?? 0, y: npc.y ?? 0 }));
    this.world.setOccupants(heroines, ambient);
  }

  /** Change maps through the world model so collision recovery is uniform. */
  enterMap(mapId: string, spawn: string): boolean {
    const position = this.spawnPos(mapId, spawn);
    if (!this.world.enter(mapId, position.x, position.y, 'down')) return false;
    this.syncStateLocation();
    this.syncWorldOccupants();
    this.recordSightings();
    return true;
  }

  private syncStateLocation(): void {
    const location = this.world.persistedLocation;
    const state = this.state.location;
    state.map = location.map;
    state.x = location.x;
    state.y = location.y;
    state.dir = location.dir;
  }

  /** One grid frame. Presentation calls this only while the world is active. */
  frame(dt: number, heldDir: GridDirection | null): WorldSignal[] {
    this.collectTick();
    const signals = this.world.update(dt, heldDir);
    this.applyWorldSignals(signals);
    return signals;
  }

  /** One first-person frame with continuous collision, then tile sync. */
  frameFirstPerson(
    dt: number,
    input: {
      forward: boolean;
      backward: boolean;
      strafeLeft: boolean;
      strafeRight: boolean;
      run: boolean;
      yawDelta: number;
    },
  ): WorldSignal[] {
    this.firstPerson = true;
    this.collectTick();
    const signals = this.world.updateFp(dt, input);
    this.applyWorldSignals(signals);
    return signals;
  }

  private applyWorldSignals(signals: WorldSignal[]): void {
    let moved = false;
    for (const signal of signals) {
      if (signal.type === 'arrived') {
        moved = true;
        this.emit('world.arrived', { x: signal.x, y: signal.y });
      } else if (signal.type === 'blocked') {
        this.cue({ type: 'ui.toast', text: signal.text, kind: 'warn' });
        this.emit('world.blocked', signal.text);
      } else if (signal.type === 'transition') {
        const transition = signal.transition;
        if (typeof transition.to === 'string' && typeof transition.spawn === 'string') {
          this.emit('world.transition', { to: transition.to, spawn: transition.spawn });
          this.enterMap(transition.to, transition.spawn);
        }
      }
    }
    if (moved) this.syncStateLocation();
  }

  /** `Collect.update`: pickups run after movement, while unfrozen. */
  collectTick(): void {
    const mapId = this.world.mapId;
    if (mapId === null || this.world.frozen) return;
    const center = this.firstPerson ? { x: this.world.fp.x, y: this.world.fp.z } : this.world.center();
    const state = this.state;
    const outcomes = this.collect.pickNear(
      { collected: state.collected, flags: state.flags },
      mapId,
      center,
      state.day,
      state.slot,
      (condition) => checkCondition(condition, this),
      this.firstPerson,
    );
    for (const outcome of outcomes) {
      if (!outcome.accepted || !outcome.item) continue;
      this.emit('collectibleCollected', outcome.item.id);
      for (const reward of outcome.rewards) {
        this.runEffects(reward.effects);
        this.cue({ type: 'ui.toast', kind: 'set', text: reward.text ?? '' });
      }
      if (outcome.completedSetBonus) {
        this.addMoney(100);
        this.cue({ type: 'ui.toast', kind: 'save', text: 'All collectibles found' });
      }
    }
  }

  setFirstPerson(active: boolean): void {
    this.firstPerson = active;
    if (active) this.world.resetFp();
  }

  /** Photo capture: metadata only; the image comes from the injected port. */
  snapPhoto(allowed: boolean): boolean {
    if (!allowed) return false;
    const image = this.capture === undefined ? null : this.capture();
    if (image === null) {
      this.cue({
        type: 'ui.toast',
        text: this.catalog.localization.get('ui.photo.fail', 'The camera jammed.'),
        kind: 'warn',
      });
      this.emit('photoFailed');
      return false;
    }
    const mapId = this.state.location.map;
    const map = this.catalog.maps[mapId];
    const subject = photoSubject({
      heroines: this.world.heroines,
      player: this.world.player,
      firstPerson: this.firstPerson ? this.world.fp : null,
    });
    const outcome = recordPhoto({
      state: { photos: this.state.photos, flags: this.state.flags },
      mapId,
      place: map ? this.catalog.t(map, 'name') : mapId,
      who: subject,
      image,
      day: this.state.day,
      slot: this.state.slot,
      now: this.now(),
    });
    if (outcome.firstOfDay && subject !== null) {
      this.affection.add(subject, 1, { kind: 'photo' });
      this.incFlag('photos_' + subject, 1);
    }
    this.cue({ type: 'audio.sfx', key: 'shutter' });
    this.emit('photoSaved', outcome.photo.id);
    return true;
  }

  removePhoto(id: string): boolean {
    return removePhoto(this.state, id);
  }

  // ------------------------------------------------------------- minigames
  beginMinigame(): boolean {
    if (this.minigame !== null) return true;
    const view = this.dialogue.view;
    if (!view || view.type !== 'minigame') return false;
    const machine = createMinigame(view.game, view.params, {
      configs: this.catalog.minigames,
      fitness: this.state.stats.fitness || 0,
      charm: this.state.stats.charm || 0,
      intellect: this.state.stats.intellect || 0,
      random: this.random,
    });
    if (machine === null) {
      this.warn('unknown minigame ' + view.game);
      this.dialogue.resolveMinigame(1);
      return false;
    }
    this.minigame = machine;
    return true;
  }

  minigamePress(value?: number, at?: number): void {
    this.minigame?.press(value, at);
    this.settleMinigame();
  }

  minigameUpdate(dt: number): void {
    if (this.minigame === null) return;
    this.minigame.update(dt);
    this.settleMinigame();
  }

  minigameSkip(): void {
    this.minigame?.skip();
    this.settleMinigame();
  }

  private settleMinigame(): void {
    const machine = this.minigame;
    if (machine === null || !machine.finished) return;
    const result = machine.result();
    if (result === null) return;
    for (const item of result.rewards) this.addItem(item, 1);
    this.lastMinigameResult = result;
    this.minigame = null;
    this.dialogue.resolveMinigame(result.tier);
  }

  // -------------------------------------------------------------- save input
  /**
   * Load a decoded state into a throwaway GameState first; live state changes
   * only when the payload is structurally usable.
   */
  applyLoadedState(raw: unknown): string | null {
    const probe = new GameState(this.catalog.config, this.catalog.heroineIds, this.now);
    probe.deserialize(raw);
    const normalized = probe.serialize();
    if (!this.catalog.maps[normalized.location.map]) return 'unknown-map';
    if (!Number.isFinite(normalized.location.x) || !Number.isFinite(normalized.location.y)) {
      return 'invalid-location';
    }
    this.state.deserialize(normalized);
    this.pending = { slots: 0, goto: null, ending: null };
    this.lastSettle = [];
    this.minigame = null;
    this.lastMinigameResult = null;
    this.dialogue.abort();
    this.refreshNpcs();
    const location = this.state.location;
    if (!this.world.enter(location.map, location.x, location.y, this.directionOf(location.dir))) {
      return 'invalid-location';
    }
    this.syncStateLocation();
    this.syncWorldOccupants();
    return null;
  }

  /** `Game.loadSlot`: load, enter, toast, then resume a due forced event. */
  loadGame(raw: unknown): boolean {
    if (this.applyLoadedState(raw) !== null) return false;
    this.enterGame();
    this.cue({
      type: 'ui.toast',
      text: this.catalog.localization.get('ui.toast.loaded', 'Game loaded.'),
      kind: 'save',
    });
    const forced = this.dueForced();
    if (forced) {
      this.world.freeze(true);
      this.cue({ type: 'world.freeze', frozen: true });
      this.beginForced({ event: forced, teleport: forced.place ?? null });
      const location = this.state.location;
      this.world.enter(location.map, location.x, location.y, this.directionOf(location.dir));
      this.syncWorldOccupants();
    }
    return true;
  }

  // ------------------------------------------------------------ schedules
  resolvePlace(heroine: string): string | null {
    return resolvePlace(this, heroine);
  }

  refreshNpcs(): void {
    this.locations = refreshNpcs(this);
    this.syncWorldOccupants();
  }

  isPresent(heroine: string, map?: string): boolean {
    return isPresent(this, this.locations, heroine, map);
  }

  presentHeroines(map?: string): string[] {
    return presentHeroines(this, this.locations, map);
  }

  recordSightings(): void {
    recordSightings(this, this.locations);
  }

  spawnPos(map: string, spawn: string): { x: number; y: number } {
    const record: MapRecord | undefined = this.catalog.maps[map];
    if (!record?.spawns) return { x: 1, y: 1 };
    const picked =
      record.spawns[spawn] ??
      record.spawns['default'] ??
      record.spawns['start'] ??
      record.spawns['from_square'] ??
      record.spawns['from_library'] ??
      Object.values(record.spawns)[0];
    return picked ? { x: picked[0], y: picked[1] } : { x: 1, y: 1 };
  }

  setLocation(map: string, x: number, y: number, dir?: string): void {
    if (map !== this.world.mapId) {
      this.world.enter(map, x, y, this.directionOf(dir ?? 'down'));
    } else {
      this.world.teleport(x, y, this.directionOf(dir ?? this.state.location.dir));
    }
    this.syncStateLocation();
    this.syncWorldOccupants();
    this.recordSightings();
  }

  placeAt(map: string, spawn: string): void {
    this.enterMap(map, spawn);
  }

  hasMarker(heroine: string): boolean {
    return this.isPresent(heroine) && !!this.events.first('meet', [heroine], heroine);
  }

  autoEvent(): EventRecord | null {
    return this.events.first('enter', this.presentHeroines(this.state.location.map));
  }

  startEvent(event: EventRecord): boolean {
    if (!this.catalog.dialogues[event.dialogue]) {
      this.warn('event ' + event.id + ' has no dialogue ' + event.dialogue);
      this.events.markRun(event);
      return false;
    }
    this.events.markRun(event);
    const slotCost = event.slotCost === undefined ? 1 : event.slotCost;
    const options: DialogueOptions = {
      heroine: event.heroine || null,
      kind: 'event',
      slotCost,
      eventId: event.id,
    };
    return !!this.dialogue.start(event.dialogue, options);
  }

  pickTalk(heroine: string): string | null {
    const character = this.catalog.characters[heroine];
    if (!character) return null;
    const stage = this.affection.stage(heroine);
    for (let level = stage; level >= 1; level--) {
      const ids = (character.talkPools?.[level] ?? []).filter((id) => {
        const graph = this.catalog.dialogues[id];
        return graph && this.checkCondition(graph.cond) && !((this.state.seen[id] ?? 0) > 0);
      });
      if (ids.length) return this.state.rng.pick(ids) ?? null;
    }
    return null;
  }

  idleLine(heroine: string): string {
    const character = this.catalog.characters[heroine];
    if (!character) return '...';
    const stage = this.affection.stage(heroine);
    const stageLines = character.idleLines?.[stage];
    const lines = stageLines ?? character.idleLines?.['1'] ?? [];
    if (!lines.length) return '...';
    const index = this.state.rng.int(lines.length);
    const key = character._k + '.idle.' + (stageLines ? stage : 1) + '.' + index;
    return this.catalog.localization.get(key, lines[index]);
  }

  startTalk(heroine: string): boolean {
    const due = this.promise
      .list('accepted')
      .find(
        (promise) =>
          promise.owner === heroine &&
          promise.dueDay === this.state.day &&
          (promise.slots ?? []).indexOf(this.state.slotName()) >= 0,
      );
    if (due?.targetEvent) {
      const event = this.catalog.eventsById[due.targetEvent];
      if (event && this.events.canRun(event, [heroine])) return this.startEvent(event);
    }
    const event = this.events.first('meet', [heroine], heroine);
    if (event) return this.startEvent(event);

    const state = this.state;
    const repeat = (state.talkedToday[heroine] || 0) > 0;
    state.talkCount[heroine] = (state.talkCount[heroine] || 0) + 1;
    state.talkedToday[heroine] = (state.talkedToday[heroine] || 0) + 1;
    this.recordMeaningfulContact(heroine, 'talk', state.day, state.slot);
    const dialogueId = this.pickTalk(heroine);
    const options: DialogueOptions = { heroine, kind: 'talk', slotCost: 1, repeat };
    if (dialogueId) return !!this.dialogue.start(dialogueId, options);
    this.affection.add(heroine, repeat ? 0 : 1, { kind: 'talk', repeat });
    const line = this.dialogueTokens(this.idleLine(heroine), heroine);
    return !!this.dialogue.startInline([{ speaker: heroine, expr: 'neutral', text: line }], options);
  }

  specials(heroine: string): EventRecord[] {
    return this.events.available('menu', [heroine], heroine);
  }

  giftableItems(): string[] {
    return Object.keys(this.state.inventory).filter(
      (id) => this.catalog.items[id] && (this.state.inventory[id] ?? 0) > 0,
    );
  }

  canGift(heroine: string): boolean {
    return !this.state.giftedToday[heroine];
  }

  giveGift(heroine: string, itemId: string): { ok: boolean; reason?: string; level?: string; delta?: number } {
    const state = this.state;
    const character = this.catalog.characters[heroine];
    if (!character || !this.catalog.items[itemId]) return { ok: false, reason: 'unknown' };
    if (state.giftedToday[heroine]) return { ok: false, reason: 'already' };
    if (!this.removeItem(itemId, 1)) return { ok: false, reason: 'none' };
    state.giftedToday[heroine] = true;
    this.incFlag('gifts_' + heroine, 1);
    this.recordMeaningfulContact(heroine, 'gift', state.day, state.slot);
    const level = this.affection.giftLevel(heroine, itemId);
    const delta = this.affection.giftDelta(level);
    const applied = this.affection.add(heroine, delta, { kind: 'gift' });
    state.knowledge.gifts = state.knowledge.gifts || {};
    const known = (state.knowledge.gifts[heroine] = state.knowledge.gifts[heroine] || {});
    known[itemId] = level;

    let line: string;
    const special = character.itemLines?.[itemId];
    if (special && (level === 'love' || level === 'dislike')) {
      line = this.catalog.localization.get(character._k + '.itemline.' + itemId, special);
    } else {
      const reactions = character.giftReactions?.[level] ?? [];
      const index = reactions.length ? state.rng.int(reactions.length) : -1;
      line = index >= 0 ? this.catalog.localization.get(character._k + '.gift.' + level + '.' + index, reactions[index]) : '...';
    }
    const expr = level === 'dislike' ? 'sad' : level === 'neutral' ? 'neutral' : 'happy';
    this.dialogue.startInline([{ speaker: heroine, expr, text: this.dialogueTokens(line, heroine) }], {
      heroine,
      kind: 'gift',
      slotCost: 0,
    });
    return { ok: true, level, delta: applied };
  }

  outings(heroine: string): { outing: OutingRecord; enabled: boolean; reason: string | null }[] {
    const character = this.catalog.characters[heroine];
    const state = this.state;
    return (character?.outings ?? []).map((outing) => {
      let reason: string | null = null;
      if (outing.slots && outing.slots.indexOf(state.slotName()) < 0) reason = 'ui.reasonTime';
      else if (!this.checkCondition(outing.cond)) reason = 'ui.reasonLocked';
      else if (state.money < (outing.cost || 0)) reason = 'ui.reasonMoney';
      else if (
        state.day - (state.outingLast[outing.id] === undefined ? -99 : state.outingLast[outing.id]!) <
        (outing.cooldown === undefined ? 2 : outing.cooldown)
      ) {
        reason = 'ui.reasonCooldown';
      }
      return { outing, enabled: !reason, reason };
    });
  }

  startOuting(heroine: string, outing: OutingRecord): boolean {
    if (!this.catalog.dialogues[outing.dialogue]) {
      this.warn('outing dialogue missing: ' + outing.dialogue);
      return false;
    }
    const state = this.state;
    this.addMoney(-(outing.cost || 0));
    state.outingLast[outing.id] = state.day;
    state.talkCount[heroine] = (state.talkCount[heroine] || 0) + 1;
    this.recordMeaningfulContact(heroine, 'outing', state.day, state.slot);
    return !!this.dialogue.start(outing.dialogue, { heroine, kind: 'outing', slotCost: 1 });
  }

  activityState(id: string): { a?: ActivityRecord; enabled: boolean; reason?: string } {
    const activity = this.catalog.activities[id];
    const state = this.state;
    if (!activity) return { enabled: false, reason: 'ui.reasonLocked' };
    if (activity.slots && activity.slots.indexOf(state.slotName()) < 0) {
      return { a: activity, enabled: false, reason: 'ui.reasonTime' };
    }
    if (!this.checkCondition(activity.cond)) return { a: activity, enabled: false, reason: 'ui.reasonWeather' };
    if (state.money < (activity.price || 0)) return { a: activity, enabled: false, reason: 'ui.reasonMoney' };
    return { a: activity, enabled: true };
  }

  doActivity(id: string): boolean {
    const status = this.activityState(id);
    if (!status.enabled) return false;
    const activity = status.a;
    if (!activity) return false;
    const state = this.state;
    if (activity.price) this.addMoney(-activity.price);
    if (activity.earn) this.addMoney(activity.earn);
    for (const stat of Object.keys(activity.stat ?? {})) this.addStat(stat, activity.stat?.[stat] ?? 0);
    if (activity.flag) this.setFlag(activity.flag);
    for (const item of Object.keys(activity.consume ?? {})) this.removeItem(item, activity.consume?.[item] ?? 0);
    const cost = activity.slots_cost === undefined ? 1 : activity.slots_cost;
    if (activity.minigame) {
      const nodes: Record<string, DialogueNode> = {
        mg: {
          minigame: activity.minigame.game,
          params: activity.minigame.params ?? {},
          next: { '0': 'r0', '1': 'r1', '2': 'r2' },
        },
      };
      for (const tier of [0, 1, 2]) {
        const result = activity.results?.[String(tier)] ?? activity.results?.['1'] ?? { text: this.catalog.t(activity, 'label') };
        nodes['r' + tier] = {
          speaker: 'narrator',
          raw: true,
          text: this.catalog.localization.get(activity._k + '.res.' + tier + '.text', result.text),
          ...(result.effects ? { effects: result.effects } : {}),
        };
      }
      return !!this.dialogue.startNodes(nodes, 'mg', { kind: 'activity', slotCost: cost });
    }
    const flavor = activity.flavor ?? [];
    const index = flavor.length ? state.rng.int(flavor.length) : -1;
    const text = index >= 0 ? this.catalog.localization.get(activity._k + '.flavor.' + index, flavor[index]) : this.catalog.t(activity, 'label');
    return !!this.dialogue.startInline([{ speaker: 'narrator', text }], { kind: 'activity', slotCost: cost });
  }

  buy(shopId: string, itemId: string): { ok: boolean; reason?: string } {
    const shop = this.catalog.shops[shopId];
    const item = this.catalog.items[itemId];
    if (!shop || !item || (shop.stock ?? []).indexOf(itemId) < 0) return { ok: false, reason: 'unknown' };
    if (this.state.money < (item.price ?? 0)) return { ok: false, reason: 'money' };
    this.addMoney(-(item.price ?? 0));
    this.addItem(itemId, 1);
    return { ok: true };
  }

  rest(): boolean {
    return !!this.dialogue.startInline(
      [{ speaker: 'narrator', text: this.catalog.localization.get('ui.restText') }],
      { kind: 'rest', slotCost: 1 },
    );
  }

  canSleep(): boolean {
    return this.state.slot >= 2;
  }

  sleep(): boolean {
    const slots = 4 - this.state.slot;
    return !!this.dialogue.startInline(
      [{ speaker: 'narrator', text: this.catalog.localization.get('ui.sleepText') }],
      { kind: 'rest', slotCost: slots },
    );
  }

  // ------------------------------------------------------------- villagers
  ambientLine(npc: { _k?: string; lines?: readonly (string | { text?: string; cond?: unknown; effects?: readonly string[] })[] }): string {
    const entries = (npc.lines ?? [])
      .map((line, index) => ({ line, index }))
      .filter((entry) => typeof entry.line === 'string' || this.checkCondition(entry.line.cond));
    if (!entries.length) return '...';
    const picked = this.state.rng.pick(entries);
    if (!picked) return '...';
    if (typeof picked.line === 'object') this.runEffects(picked.line.effects);
    return this.catalog.localization.get(
      (npc._k ?? '') + '.line.' + picked.index,
      typeof picked.line === 'string' ? picked.line : picked.line.text,
    );
  }

  villager(id: string): VillagerRecord {
    return this.catalog.villagers.members[id] ?? { id };
  }

  friendPts(id: string): number {
    return this.state.friends[id] || 0;
  }

  friendLevel(id: string): number {
    const thresholds = this.catalog.villagers.levels.length
      ? this.catalog.villagers.levels
      : [0, 2, 5, 9];
    const points = this.friendPts(id);
    let level = 0;
    thresholds.forEach((threshold, index) => {
      if (points >= threshold) level = index;
    });
    return level;
  }

  friendName(id: string): string {
    const names = this.catalog.villagers.levelNames;
    const level = this.friendLevel(id);
    return this.catalog.localization.get('friend.' + level, names[level] || 'Lv ' + level);
  }

  addFriend(id: string, amount: number): string[] & { bond?: string | null } {
    const before = this.friendLevel(id);
    this.state.friends[id] = this.friendPts(id) + amount;
    const after = this.friendLevel(id);
    const out: string[] & { bond?: string | null } = [];
    if (after > before) {
      out.push(
        this.catalog.localization
          .get('friend.up', '{name} is now: {lvl}')
          .replace('{name}', this.npcName(id))
          .replace('{lvl}', this.friendName(id)),
      );
      const villager = this.villager(id);
      if (after >= 3 && villager.bond && !this.state.flags['bond_' + id]) {
        this.setFlag('bond_' + id, true);
        this.runEffects(villager.bond.effects);
        out.bond = this.catalog.localization.get('villager.' + id + '.bond', villager.bond.text);
      }
    }
    return out;
  }

  npcName(id: string): string {
    for (const map of Object.values(this.catalog.maps)) {
      for (const area of map.ambient ?? []) {
        if (area.id === id) {
          return this.catalog.localization.get((area._k ?? '') + '.name', area.name);
        }
      }
    }
    return id;
  }

  npcChat(npc: { id: string; _k?: string; lines?: readonly (string | { text?: string; cond?: unknown; effects?: readonly string[] })[] }): {
    text: string;
    notes: string[];
    bond: string | null;
  } {
    const state = this.state;
    const id = npc.id;
    const villager = this.villager(id);
    const level = this.friendLevel(id);
    const pool: { i: number; l: string | { text?: string; cond?: unknown; effects?: readonly string[] } }[] = [];
    (npc.lines ?? []).forEach((line, index) => {
      if (typeof line === 'string' || this.checkCondition(line.cond)) pool.push({ i: index, l: line });
    });
    const extra = (villager.chat ?? [])
      .map((line, index) => ({ line, index }))
      .filter((entry) => entry.line.level !== undefined && entry.line.level <= level);
    let text: string;
    const slotKey = state.day * 4 + state.slot;
    const first = state.npcChat[id] !== slotKey;
    const unseen = extra.filter((entry) => !state.flags['villc_' + id + '_' + entry.index]);
    if (unseen.length && (first || !pool.length)) {
      const entry = unseen[0]!;
      state.flags['villc_' + id + '_' + entry.index] = true;
      text = this.catalog.localization.get('villager.' + id + '.chat.' + entry.index, entry.line.text);
    } else {
      type PoolPick =
        | { kind: 'a'; entry: { i: number; l: string | { text?: string; cond?: unknown; effects?: readonly string[] } } }
        | { kind: 'b'; entry: { line: { text?: string; level?: number }; index: number } };
      const all: PoolPick[] = [
        ...pool.map((entry) => ({ kind: 'a' as const, entry })),
        ...extra.map((entry) => ({ kind: 'b' as const, entry: { line: entry.line, index: entry.index } })),
      ];
      const picked: PoolPick | null | undefined = all.length ? state.rng.pick(all) : null;
      if (!picked) text = '...';
      else if (picked.kind === 'a') {
        const line = picked.entry.l;
        if (typeof line === 'object') this.runEffects(line.effects);
        text = this.catalog.localization.get(
          (npc._k ?? '') + '.line.' + picked.entry.i,
          typeof line === 'string' ? line : line.text,
        );
      } else {
        text = this.catalog.localization.get(
          'villager.' + id + '.chat.' + picked.entry.index,
          picked.entry.line.text,
        );
      }
    }
    const notes: string[] = [];
    if (first) {
      state.npcChat[id] = slotKey;
      notes.push(...this.addFriend(id, 1));
    }
    const bond =
      notes.length && this.friendLevel(id) >= 3 && state.flags['bond_' + id] && !state.flags['bondshown_' + id]
        ? (this.setFlag('bondshown_' + id, true),
          this.catalog.localization.get('villager.' + id + '.bond', villager.bond?.text ?? ''))
        : null;
    return { text, notes, bond };
  }

  npcCanGift(id: string): boolean {
    return !this.state.giftedToday['npc_' + id];
  }

  npcGift(npc: { id: string }, itemId: string): { liked: boolean; notes: string[] } | null {
    const state = this.state;
    const id = npc.id;
    const villager = this.villager(id);
    if (!this.removeItem(itemId, 1)) return null;
    state.giftedToday['npc_' + id] = true;
    const liked = (villager.likes ?? []).indexOf(itemId) >= 0;
    const notes = this.addFriend(id, liked ? 3 : 1);
    if (liked) this.addMoney(3);
    return { liked, notes };
  }

  npcFavor(id: string): { f: NonNullable<VillagerRecord['favor']>; asked: boolean; has: boolean } | null {
    const favor = this.villager(id).favor;
    if (!favor || this.state.flags['favor_' + id + '_done']) return null;
    return {
      f: favor,
      asked: !!this.state.flags['favor_' + id + '_asked'],
      has: (this.state.inventory[favor.item] || 0) > 0,
    };
  }

  npcFavorAsk(id: string): string {
    const favor = this.villager(id).favor;
    this.setFlag('favor_' + id + '_asked', true);
    return this.catalog.localization.get('villager.' + id + '.favor.ask', favor?.ask);
  }

  npcFavorDone(id: string): { text: string; notes: string[] } | null {
    const favor = this.villager(id).favor;
    if (!favor || !this.removeItem(favor.item, 1)) return null;
    this.setFlag('favor_' + id + '_done', true);
    this.runEffects(favor.effects);
    return {
      text: this.catalog.localization.get('villager.' + id + '.favor.done', favor.done),
      notes: this.addFriend(id, 3),
    };
  }

  npcGossip(id: string): { i: number; g: NonNullable<VillagerRecord['gossip']>[number]; pending: boolean } | null {
    const state = this.state;
    const level = this.friendLevel(id);
    const list = this.villager(id).gossip ?? [];
    const index = list.findIndex(
      (entry, position) => entry.level !== undefined && entry.level <= level && !state.flags['goss_' + id + '_' + position],
    );
    if (index < 0) return null;
    return {
      i: index,
      g: list[index]!,
      pending: list.some((entry, position) => entry.level !== undefined && entry.level > level && !state.flags['goss_' + id + '_' + position]),
    };
  }

  npcGossipTake(id: string): string | null {
    const result = this.npcGossip(id);
    if (!result) return null;
    this.setFlag('goss_' + id + '_' + result.i, true);
    this.runEffects(result.g.effects);
    return this.catalog.localization.get('villager.' + id + '.gossip.' + result.i, result.g.text);
  }

  hotspotVisible(hotspot: { cond?: unknown; slots?: readonly string[]; alwaysShow?: boolean }): boolean {
    return (
      this.checkCondition(hotspot.cond) &&
      (!hotspot.slots || hotspot.slots.indexOf(this.state.slotName()) >= 0 || hotspot.alwaysShow === true)
    );
  }

  knownSchedule(heroine: string): Record<string, { map: string; anchor: string; weather: string }> {
    return this.state.knowledge.schedule[heroine] ?? {};
  }

  // ------------------------------------------------------------------ time
  advanceSlots(count: number, steps: SettlementStep[]): void {
    const state = this.state;
    for (let index = 0; index < count; index++) {
      const result = state.stepSlot((day) => this.onNewDay(day));
      if (result.over) {
        const id = selectEnding(this);
        state.ending = id;
        steps.push({ type: 'ending', id });
        return;
      }
      this.refreshNpcs();
      steps.push({
        type: 'slot',
        day: state.day,
        slot: state.slot,
        weather: state.weather(),
        newDay: result.newDay,
      });
      if (result.newDay) {
        this.lastAutosaveOk = this.autosave ? this.autosave() : null;
        steps.push({ type: 'autosave' });
      }
      const forced = this.events.first('forced', []);
      if (forced) {
        steps.push({ type: 'forced', event: forced, teleport: forced.place || null });
        return;
      }
    }
  }

  dueForced(): EventRecord | null {
    return this.events.first('forced', []);
  }

  beginForced(step: { teleport?: unknown; event: EventRecord }): boolean {
    const teleport = step.teleport;
    if (teleport && typeof teleport === 'object') {
      const place = teleport as { map?: string; spawn?: string };
      if (place.map && place.spawn) {
        const position = this.spawnPos(place.map, place.spawn);
        this.setLocation(place.map, position.x, position.y, 'down');
      }
    }
    return this.startEvent(step.event);
  }

  startPromiseAttendance(promiseId: string): boolean {
    const promise = this.promise.get(promiseId);
    if (!promise || promise.status !== 'accepted') return false;
    const state = this.state;
    const currentSlot = state.slotName();
    if (promise.dueDay !== state.day || (promise.slots ?? []).indexOf(currentSlot) < 0) {
      this.warn(
        `Flow.startPromiseAttendance: promise '${promiseId}' is not due right now (due day ${promise.dueDay}, slot ${(promise.slots ?? []).join('/')}; current day ${state.day}, slot ${currentSlot})`,
      );
      return false;
    }
    const event = promise.targetEvent ? this.catalog.eventsById[promise.targetEvent] : undefined;
    if (!event || !this.catalog.dialogues[event.dialogue] || !promise.place || !this.catalog.maps[promise.place]) {
      return false;
    }
    const previousMap = state.location.map;
    if (promise.place) state.location.map = promise.place;
    const ready = this.events.canRun(event, [promise.owner]);
    state.location.map = previousMap;
    if (!ready) return false;
    if (this.dialogue.active) return false;
    const place = promise.place;
    if (place) {
      const spawn = this.spawnPos(place, 'default');
      this.setLocation(place, spawn.x, spawn.y, 'down');
    }
    return this.startEvent(event);
  }

  /** Dialogue finished: apply costs and compute the ordered settlement. */
  private onDialogueEnd(payload: unknown): void {
    const info = payload as { opts?: Record<string, unknown>; heroine?: string | null } | null;
    const options = info?.opts ?? {};
    const state = this.state;
    const steps: SettlementStep[] = [];
    let finale = false;
    if (typeof options.eventId === 'string') {
      const event = this.catalog.eventsById[options.eventId];
      if (event) {
        this.events.complete(event);
        finale = !!event.finale;
      }
    }
    const contactHeroine = typeof options.heroine === 'string' ? options.heroine : null;
    if (contactHeroine) {
      const heroine = contactHeroine;
      const kind = typeof options.kind === 'string' ? options.kind : 'talk';
      this.recordMeaningfulContact(heroine, kind, state.day, state.slot);
      const accepted = this.promise.list('accepted').filter((promise) => promise.owner === heroine);
      const currentSlot = state.slotName();
      const currentLocation = state.location.map;
      for (const promise of accepted) {
        const isAttendance =
          kind === 'promise_attendance' ||
          (typeof options.promiseId === 'string' && options.promiseId === promise.id) ||
          (promise.targetEvent !== undefined && options.eventId === promise.targetEvent) ||
          (typeof options.eventId === 'string' && options.eventId === 'event_' + promise.id) ||
          options.isPromiseEvent === true;
        if (
          isAttendance &&
          promise.dueDay === state.day &&
          (promise.slots ?? []).indexOf(currentSlot) >= 0 &&
          (!promise.place || promise.place === currentLocation)
        ) {
          this.promise.complete(promise.id, {
            day: state.day,
            slot: currentSlot,
            location: currentLocation,
            attendedPromise: promise.id,
            sourceAction: 'promise_attendance',
          });
        }
      }
    }
    const baseCost = typeof options.slotCost === 'number' ? options.slotCost : 0;
    const slots = baseCost + this.pending.slots;
    const destination = this.pending.goto;
    const ending = this.pending.ending;
    this.resetPending();
    if (destination) {
      const position = this.spawnPos(destination.map, destination.spawn);
      this.setLocation(destination.map, position.x, position.y, 'down');
      steps.push({ type: 'teleport', map: destination.map, x: position.x, y: position.y });
    }
    if (ending || finale) {
      const id = ending || selectEnding(this);
      state.ending = id;
      steps.push({ type: 'ending', id });
    } else if (slots > 0) {
      this.advanceSlots(slots, steps);
    }
    this.lastSettle = steps;
    this.emit('settled', steps);
  }

  private onNewDay(day: number): void {
    const state = this.state;
    this.promise.resolveDeadlines(day, 0);
    const offer = (key: string, condition: boolean, from: number, to: number): void => {
      if (condition && day >= from && day <= to && !this.promise.get(key)) this.promise.offer(key);
    };
    offer(
      'promise_mira_clinic_01',
      !!(state.flag('knows_knee') || state.flag('mira_e3_done') || state.flag('ev_mira_e3')),
      6,
      11,
    );
    offer(
      'promise_yuki_manuscript_01',
      !!(state.flag('knows_novel') || state.flag('yuki_arc_done') || state.flag('ev_yuki_e4')),
      8,
      12,
    );
    offer(
      'promise_rin_arcade_01',
      !!(state.flag('rin_arcade_secret') || state.flag('ev_rin_e1') || state.flag('rin_e1_done')),
      6,
      10,
    );
    offer('promise_mira_dawn_jog_01', !!state.flag('mira_e3_done'), 12, 15);
    offer('promise_rin_recital_support_01', !!state.flag('knows_family_pressure'), 11, 14);
    offer('promise_yuki_lighthouse_01', !!state.flag('knows_novel'), 13, 16);
    if (
      day >= 10 &&
      day <= 13 &&
      state.flag('met_mira') &&
      state.flag('met_rin') &&
      (state.affection['mira'] || 0) >= 25 &&
      (state.affection['rin'] || 0) >= 25
    ) {
      if (!this.promise.get('promise_conflict_mira_day14')) this.promise.offer('promise_conflict_mira_day14');
      if (!this.promise.get('promise_conflict_rin_day14')) this.promise.offer('promise_conflict_rin_day14');
    }

    this.relationship.dailyTick(day);
    this.rival.dailyTick(day);

    const history = this.rumor.get().history;
    if (day === 8 && state.flag('met_yuki') && !history.some((entry) => entry.id?.startsWith('rumor_yuki_plagiarism'))) {
      this.rumor.spawn('rumor_yuki_plagiarism', 8);
    } else if (day === 12 && state.flag('met_mira') && !history.some((entry) => entry.id?.startsWith('rumor_mira_injury'))) {
      this.rumor.spawn('rumor_mira_injury', 12);
    } else if (
      day === 15 &&
      state.flag('met_rin') &&
      (state.flag('rin_arcade_outing') || state.flag('witnessed_arcade_outing')) &&
      !history.some((entry) => entry.id?.startsWith('rumor_rin_arcade'))
    ) {
      this.rumor.spawn('rumor_rin_arcade', 15);
    }
    this.rumor.dailyTick(day);
    this.emit('day_tick', { day });
  }

  // ------------------------------------------------------------- helpers
  dialogueTokens(text: string | undefined, speaker: string | null): string {
    return String(text ?? '').replace(/\{(\w+)\}/g, (match: string, token: string) => {
      switch (token) {
        case 'player':
          return this.state.playerName;
        case 'nick':
          return speaker ? this.affection.nickname(speaker) : this.state.playerName;
        case 'heroine':
          return speaker ? this.catalog.t(this.catalog.characters[speaker], 'name') : match;
        case 'day':
          return String(this.state.day);
        case 'money':
          return String(this.state.money);
        case 'weekday':
          return cap(this.state.weekday());
        case 'weather':
          return this.state.weather();
        default:
          return match;
      }
    });
  }

  getView(): DialogueView | null {
    return this.dialogue.view;
  }

  endingParagraphs(ending: EndingRecord): string[] {
    return endingParagraphs(this, ending);
  }

  evaluateEnding(): string | null {
    return selectEnding(this);
  }

  getEnding(id: string): EndingRecord | null {
    return getEnding(this.catalog, id);
  }

  stateHash(): number {
    return fnv1a(stableStringify(this.state.serialize()));
  }

  npcSchedule(heroine: string, slot: number | string, weather: string) {
    return getNpcSchedule(this.catalog, heroine, slot, weather);
  }

  activeNpcsForMap(mapId: string, slot: number, weather: string) {
    return getActiveNpcsForMap(this.catalog, mapId, slot, weather);
  }
}
