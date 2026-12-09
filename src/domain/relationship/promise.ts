/** Promises, deadlines and conflicts (`js/core/PromiseManager.js`). */

import type { SocialHost } from '../game/host';
import type { PromiseLedgerData, PromiseRecordData } from '../session/state';
import { SLOT_NAMES } from '../session/state';

export interface CompleteOptions {
  day?: number;
  slot?: number | string;
  location?: string;
  attendedPromise?: string;
  sourceAction?: string;
  eventId?: string;
  isPromiseEvent?: boolean;
  force?: boolean;
}

export class PromiseService {
  constructor(private readonly host: SocialHost) {}

  private get state() {
    return this.host.state;
  }

  defaultState(): PromiseLedgerData {
    return { byId: {}, history: [] };
  }

  private stateOrInit(): PromiseLedgerData {
    if (!this.state.promises) this.state.promises = this.defaultState();
    return this.state.promises;
  }

  get(id: string): PromiseRecordData | null {
    return this.stateOrInit().byId[id] ?? null;
  }

  offer(templateId: string): PromiseRecordData | null {
    const template = this.host.catalog.promises[templateId];
    if (!template) {
      this.host.warn(`PromiseManager: unknown template '${templateId}'`);
      return null;
    }
    const day = this.state.day || 1;
    if (template.dueDay !== undefined && day >= template.dueDay) {
      this.host.warn(`PromiseManager: cannot offer '${templateId}' on day ${day} (due day was ${template.dueDay})`);
      return null;
    }
    if (template.offerUntilDay !== undefined && day > template.offerUntilDay) {
      this.host.warn(
        `PromiseManager: offer window expired for '${templateId}' on day ${day} (offer until day ${template.offerUntilDay})`,
      );
      return null;
    }
    const ledger = this.stateOrInit();
    if (!ledger.byId[templateId]) {
      const record: PromiseRecordData = {
        ...template,
        status: 'offered',
        createdDay: day,
        acceptedDay: null,
        hasConflict: false,
        history: [],
      };
      if (template.slots) record.slots = [...template.slots];
      if (template.effectsOnComplete) record.effectsOnComplete = [...template.effectsOnComplete];
      if (template.effectsOnMiss) record.effectsOnMiss = [...template.effectsOnMiss];
      if (template.effectsOnCancel) record.effectsOnCancel = [...template.effectsOnCancel];
      ledger.byId[templateId] = record;
    }
    this.host.emit('promise_offered', { promise: ledger.byId[templateId] });
    return ledger.byId[templateId] ?? null;
  }

  accept(id: string): boolean {
    let promise = this.get(id);
    if (!promise) promise = this.offer(id);
    if (!promise) return false;
    if (['completed', 'canceled', 'missed', 'expired'].includes(promise.status)) return false;

    const day = this.state.day || 1;
    if (promise.dueDay !== undefined && day >= promise.dueDay) {
      promise.status = 'expired';
      this.host.warn(
        `PromiseManager: cannot accept promise '${id}' on day ${day} because dueDay ${promise.dueDay} has passed or arrived`,
      );
      return false;
    }
    if (promise.offerUntilDay !== undefined && day > promise.offerUntilDay) {
      promise.status = 'expired';
      this.host.warn(
        `PromiseManager: cannot accept promise '${id}' on day ${day} because offerUntilDay ${promise.offerUntilDay} has passed`,
      );
      return false;
    }

    promise.status = 'accepted';
    promise.acceptedDay = this.state.day;
    const conflict = this.conflictsWith(id);
    if (conflict) {
      promise.hasConflict = true;
      conflict.hasConflict = true;
      this.host.emit('toast', {
        kind: 'warning',
        text: `Cảnh báo: Bạn vừa nhận hai lời hẹn trùng giờ vào Ngày ${promise.dueDay}!`,
      });
    }
    const owner = this.host.catalog.characters[promise.owner];
    this.host.addJournal({
      key: `promise_accept_${id}`,
      day: this.state.day,
      type: 'promise_accepted',
      title: `[Nhận lời hẹn] ${promise.title}`,
      text: `Đã nhận lời hẹn với ${owner?.name || promise.owner}: "${promise.title}" (Hạn: Ngày ${promise.dueDay}).`,
    });
    this.host.emit('promise_accepted', { promise, conflict: !!conflict });
    return true;
  }

  decline(id: string): boolean {
    let promise = this.get(id);
    if (!promise) promise = this.offer(id);
    if (!promise) return false;
    promise.status = 'declined';
    this.host.emit('promise_declined', { promise });
    return true;
  }

  cancel(id: string, reason?: string): boolean {
    const promise = this.get(id);
    if (!promise || promise.status !== 'accepted') return false;
    promise.status = 'canceled';
    promise.resolvedDay = this.state.day;
    promise.cancelReason = reason || 'player_canceled';
    if (promise.effectsOnCancel?.length) {
      for (const effect of promise.effectsOnCancel) {
        this.host.runEffects(effect, { cause: 'promise_canceled', promiseId: id });
      }
    }
    this.stateOrInit().history.push({ id, status: 'canceled', day: this.state.day });
    const owner = this.host.catalog.characters[promise.owner];
    this.host.addJournal({
      key: `promise_cancel_${id}`,
      day: this.state.day,
      type: 'promise_canceled',
      title: `[Hủy hẹn] ${promise.title}`,
      text: `Bạn đã báo trước hủy cuộc hẹn với ${owner?.name || promise.owner}: "${promise.title}".`,
    });
    this.host.emit('promise_canceled', { promise });
    return true;
  }

  complete(id: string, extra?: CompleteOptions | string): boolean {
    const promise = this.get(id);
    if (!promise || promise.status !== 'accepted') return false;
    const options: CompleteOptions =
      typeof extra === 'object' && extra !== null
        ? extra
        : typeof extra === 'string'
          ? { sourceAction: extra }
          : {};
    const currentDay = options.day !== undefined ? options.day : this.state.day;
    const currentSlot =
      options.slot !== undefined
        ? typeof options.slot === 'number'
          ? SLOT_NAMES[options.slot] ?? this.state.slotName()
          : options.slot
        : this.state.slotName();
    const currentLocation = options.location || this.state.location.map;

    if (!options.force) {
      const attended =
        options.attendedPromise === id ||
        options.sourceAction === 'promise_attendance' ||
        options.sourceAction === 'authored_event' ||
        options.sourceAction === 'attended_event' ||
        options.sourceAction === 'attendance' ||
        (promise.targetEvent && options.eventId === promise.targetEvent) ||
        options.isPromiseEvent === true;
      if (!attended) {
        this.host.warn(`PromiseManager: cannot complete promise '${id}' without explicit promise attendance token`);
        return false;
      }
      if (promise.dueDay !== undefined && currentDay !== promise.dueDay) {
        this.host.warn(`PromiseManager: cannot complete promise '${id}' on day ${currentDay} (due day ${promise.dueDay})`);
        return false;
      }
      if (promise.slots?.length && promise.slots.indexOf(currentSlot) < 0) {
        this.host.warn(
          `PromiseManager: cannot complete promise '${id}' during slot '${currentSlot}' (due slots: ${promise.slots.join(',')})`,
        );
        return false;
      }
      if (promise.place && currentLocation && currentLocation !== promise.place) {
        this.host.warn(
          `PromiseManager: cannot complete promise '${id}' at location '${currentLocation}' (due at '${promise.place}')`,
        );
        return false;
      }
    }

    promise.status = 'completed';
    promise.resolvedDay = currentDay;
    promise.sourceAction = options.sourceAction || 'attendance';
    if (promise.effectsOnComplete?.length) {
      for (const effect of promise.effectsOnComplete) {
        this.host.runEffects(effect, { cause: 'promise_completed', promiseId: id });
      }
    }
    if (promise.owner) this.host.recordMeaningfulContact(promise.owner, 'promise', currentDay, this.state.slot);
    this.stateOrInit().history.push({ id, status: 'completed', day: currentDay });
    const owner = this.host.catalog.characters[promise.owner];
    this.host.addJournal({
      key: `promise_comp_${id}`,
      day: currentDay,
      type: 'promise',
      title: `[Lời hứa hoàn thành] ${promise.title}`,
      text: `Bạn đã giữ đúng hẹn với ${owner?.name || promise.owner}: "${promise.title}".`,
    });
    this.host.emit('promise_completed', { promise });
    return true;
  }

  miss(id: string): boolean {
    const promise = this.get(id);
    if (!promise || promise.status !== 'accepted') return false;
    promise.status = 'missed';
    promise.resolvedDay = this.state.day;
    if (promise.effectsOnMiss?.length) {
      for (const effect of promise.effectsOnMiss) {
        this.host.runEffects(effect, { cause: 'promise_missed', promiseId: id });
      }
    }
    const owner = this.host.catalog.characters[promise.owner];
    this.host.addJournal({
      key: `promise_miss_${id}`,
      day: this.state.day,
      type: 'promise_missed',
      title: `[Thất hứa] ${promise.title}`,
      text: `Bạn đã thất hứa với ${owner?.name || promise.owner}: "${promise.title}".`,
    });
    this.stateOrInit().history.push({ id, status: 'missed', day: this.state.day });
    this.host.emit('promise_missed', { promise });
    return true;
  }

  conflictsWith(id: string): PromiseRecordData | null {
    const target = this.get(id) ?? this.host.catalog.promises[id] ?? null;
    if (!target) return null;
    const active = this.list('accepted');
    for (const promise of active) {
      if (promise.id === id) continue;
      if (promise.dueDay === target.dueDay) {
        const overlap = (promise.slots ?? []).some((slot) => (target.slots ?? []).indexOf(slot) >= 0);
        if (overlap) return promise;
      }
    }
    return null;
  }

  list(statusFilter?: string): PromiseRecordData[] {
    const all = Object.values(this.stateOrInit().byId);
    const day = this.state.day || 1;
    for (const promise of all) {
      if (promise.status === 'offered') {
        if (
          (promise.dueDay !== undefined && day >= promise.dueDay) ||
          (promise.offerUntilDay !== undefined && day > promise.offerUntilDay)
        ) {
          promise.status = 'expired';
        }
      }
    }
    return statusFilter ? all.filter((promise) => promise.status === statusFilter) : all;
  }

  resolveDeadlines(day: number, slotIndex: number): void {
    for (const promise of this.list('accepted')) {
      if (promise.dueDay === undefined) continue;
      if (promise.dueDay < day) {
        this.miss(promise.id);
      } else if (promise.dueDay === day) {
        // Same rule as `Math.max(...slots)`, without spreading a save-supplied
        // array: an empty list keeps the legacy `-Infinity` (miss right away).
        let maxSlotIndex = Number.NEGATIVE_INFINITY;
        for (const slot of promise.slots ?? []) {
          const index = (SLOT_NAMES as readonly string[]).indexOf(slot);
          if (index > maxSlotIndex) maxSlotIndex = index;
        }
        if (slotIndex > maxSlotIndex) this.miss(promise.id);
      }
    }
  }

  handleCommand(templateId: string, action: string, extra?: unknown, ctx?: unknown): unknown {
    switch (action) {
      case 'offer':
        return this.offer(templateId);
      case 'accept':
        return this.accept(templateId);
      case 'decline':
        return this.decline(templateId);
      case 'cancel':
        return this.cancel(templateId, typeof extra === 'string' ? extra : undefined);
      case 'complete':
        return this.complete(templateId, {
          attendedPromise: templateId,
          sourceAction: 'authored_event',
          ...(extra !== null && typeof extra === 'object' ? extra : {}),
        });
      default:
        this.host.warn(`PromiseManager: unknown action '${action}'`);
        return undefined;
    }
  }
}
