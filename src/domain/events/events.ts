/** Event eligibility and deterministic rolls (`js/core/EventManager.js`). */

import type { ContentCatalog, EventRecord } from '../content/types';
import type { GameState } from '../session/state';
import type { JournalInput } from '../game/types';

export interface EventHost {
  readonly state: GameState;
  readonly catalog: ContentCatalog;
  checkCondition(condition: unknown): boolean;
  addJournal(entry: JournalInput): void;
  runEffects(list: readonly string[] | string | undefined): void;
}

export class EventEngine {
  constructor(private readonly host: EventHost) {}

  private get state() {
    return this.host.state;
  }

  record(id: string): { count: number; lastDay: number; lastSlot: number } | null {
    return this.state.eventLog[id] ?? null;
  }

  ready(event: EventRecord): boolean {
    const record = this.record(event.id);
    if (!record) return true;
    if (!event.repeatable) return false;
    const cooldown = event.cooldown === undefined ? 1 : event.cooldown;
    if (record.lastDay === this.state.day && cooldown > 0) return false;
    return this.state.day - record.lastDay >= cooldown;
  }

  /** FNV-style event/day/slot hash, unchanged from the source. */
  roll(event: EventRecord): number {
    const key = event.id + ':' + this.state.day + ':' + this.state.slot;
    let hash = 2166136261;
    for (let index = 0; index < key.length; index++) {
      hash ^= key.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return ((hash >>> 0) % 10000) / 10000;
  }

  canRun(event: EventRecord, presentHeroines?: readonly string[]): boolean {
    if (!this.ready(event)) return false;
    const record = this.record(event.id);
    if (
      event.random &&
      this.state.flags['rnd_day'] === this.state.day &&
      !(record && record.lastDay === this.state.day && record.lastSlot === this.state.slot)
    ) {
      return false;
    }
    if (event.chance !== undefined && this.roll(event) >= event.chance) return false;
    if (
      event.heroine &&
      event.trigger !== 'forced' &&
      (presentHeroines ?? []).indexOf(event.heroine) < 0
    ) {
      return false;
    }
    return this.host.checkCondition(event.cond);
  }

  available(trigger: string, presentHeroines?: readonly string[], heroine?: string): EventRecord[] {
    return this.host.catalog.events
      .filter(
        (event) =>
          event.trigger === trigger &&
          (!heroine || event.heroine === heroine) &&
          this.canRun(event, presentHeroines),
      )
      .sort((a, b) => (b.priority || 0) - (a.priority || 0));
  }

  first(trigger: string, presentHeroines?: readonly string[], heroine?: string): EventRecord | null {
    return this.available(trigger, presentHeroines, heroine)[0] ?? null;
  }

  markRun(event: EventRecord): void {
    const record = this.state.eventLog[event.id] ?? { count: 0, lastDay: 0, lastSlot: 0 };
    record.count++;
    record.lastDay = this.state.day;
    record.lastSlot = this.state.slot;
    this.state.eventLog[event.id] = record;
    this.state.flags['ev_' + event.id] = true;
    if (event.random) this.state.flags['rnd_day'] = this.state.day;
  }

  complete(event: EventRecord): void {
    if (!event.journal) return;
    if (typeof event.journal === 'object') {
      this.host.addJournal({
        key: event.id,
        title: this.host.catalog.localization.get(
          (event._k ?? 'event.' + event.id) + '.jtitle',
          event.journal.title,
        ),
        text: this.host.catalog.localization.get(
          (event._k ?? 'event.' + event.id) + '.jtext',
          event.journal.text,
        ),
      });
      return;
    }
    if (this.host.catalog.journal[event.journal]) this.host.runEffects('journal ' + event.journal);
  }
}
