/* ============================================================================
 * PromiseManager.js  —  explicit commitments, deadlines & conflict resolution
 * Tracks promises, calendar deadlines, conflicts, completion attendance,
 * and psychological consequences for broken commitments.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = (root.TS = root.TS || {});

  const PromiseManager = {
    defaultState() {
      return { byId: {}, history: [] };
    },

    _state() {
      const gs = TS.GameState;
      if (!gs.promises) gs.promises = this.defaultState();
      return gs.promises;
    },

    get(id) {
      return this._state().byId[id] || null;
    },

    offer(templateId) {
      const pData = (TS.Data.promises && TS.Data.promises[templateId]) || null;
      if (!pData) {
        TS.warn(`PromiseManager: unknown template '${templateId}'`);
        return null;
      }
      const day = TS.GameState.day || 1;
      if (pData.dueDay !== undefined && day >= pData.dueDay) {
        TS.warn(`PromiseManager: cannot offer '${templateId}' on day ${day} (due day was ${pData.dueDay})`);
        return null;
      }
      if (pData.offerUntilDay !== undefined && day > pData.offerUntilDay) {
        TS.warn(`PromiseManager: offer window expired for '${templateId}' on day ${day} (offer until day ${pData.offerUntilDay})`);
        return null;
      }
      const st = this._state();
      if (!st.byId[templateId]) {
        st.byId[templateId] = Object.assign({}, pData, {
          status: 'offered',
          createdDay: day,
          acceptedDay: null,
          hasConflict: false,
          history: []
        });
      }
      TS.GameState.events.emit('promise_offered', { promise: st.byId[templateId] });
      return st.byId[templateId];
    },

    accept(id) {
      let p = this.get(id);
      if (!p) p = this.offer(id);
      if (!p) return false;
      if (p.status === 'completed' || p.status === 'canceled' || p.status === 'missed' || p.status === 'expired') {
        return false;
      }

      const day = TS.GameState.day || 1;
      if (p.dueDay !== undefined && day >= p.dueDay) {
        p.status = 'expired';
        TS.warn(`PromiseManager: cannot accept promise '${id}' on day ${day} because dueDay ${p.dueDay} has passed or arrived`);
        return false;
      }
      if (p.offerUntilDay !== undefined && day > p.offerUntilDay) {
        p.status = 'expired';
        TS.warn(`PromiseManager: cannot accept promise '${id}' on day ${day} because offerUntilDay ${p.offerUntilDay} has passed`);
        return false;
      }

      p.status = 'accepted';
      p.acceptedDay = TS.GameState.day;

      // Check conflict with other accepted commitments
      const conflict = this.conflictsWith(id);
      if (conflict) {
        p.hasConflict = true;
        conflict.hasConflict = true;
        TS.GameState.events.emit('toast', {
          kind: 'warning',
          text: `Cảnh báo: Bạn vừa nhận hai lời hẹn trùng giờ vào Ngày ${p.dueDay}!`
        });
      }

      // Record in journal with title and deduplication
      const gs = TS.GameState;
      gs.addJournal({
        key: `promise_accept_${id}`,
        day: gs.day,
        type: 'promise_accepted',
        title: `[Nhận lời hẹn] ${p.title}`,
        text: `Đã nhận lời hẹn với ${TS.Data.characters[p.owner]?.name || p.owner}: "${p.title}" (Hạn: Ngày ${p.dueDay}).`
      });

      TS.GameState.events.emit('promise_accepted', { promise: p, conflict: !!conflict });
      return true;
    },

    decline(id) {
      let p = this.get(id);
      if (!p) p = this.offer(id);
      if (!p) return false;
      p.status = 'declined';
      TS.GameState.events.emit('promise_declined', { promise: p });
      return true;
    },

    cancel(id, reason) {
      const p = this.get(id);
      if (!p || p.status !== 'accepted') return false;
      p.status = 'canceled';
      p.resolvedDay = TS.GameState.day;
      p.cancelReason = reason || 'player_canceled';

      // Run effects on early cancellation
      if (p.effectsOnCancel && p.effectsOnCancel.length) {
        p.effectsOnCancel.forEach(eff => TS.Effects.run(eff, { cause: 'promise_canceled', promiseId: id }));
      }

      this._state().history.push({ id, status: 'canceled', day: TS.GameState.day });
      TS.GameState.addJournal({
        key: `promise_cancel_${id}`,
        day: TS.GameState.day,
        type: 'promise_canceled',
        title: `[Hủy hẹn] ${p.title}`,
        text: `Bạn đã báo trước hủy cuộc hẹn với ${TS.Data.characters[p.owner]?.name || p.owner}: "${p.title}".`
      });
      TS.GameState.events.emit('promise_canceled', { promise: p });
      return true;
    },

    complete(id, extra) {
      const p = this.get(id);
      if (!p || p.status !== 'accepted') return false;

      const gs = TS.GameState;
      const opts = typeof extra === 'object' && extra !== null ? extra : { sourceAction: extra };
      const currentDay = opts.day !== undefined ? opts.day : gs.day;
      const currentSlot = opts.slot !== undefined ? (typeof opts.slot === 'number' ? gs.SLOTS[opts.slot] : opts.slot) : gs.slotName();
      const currentLoc = opts.location || (gs.location && gs.location.map);

      // Unless explicitly forced, validate day, slot, location, and attendance token
      if (!opts.force) {
        const isAttended = opts.attendedPromise === id ||
                           opts.sourceAction === 'promise_attendance' ||
                           opts.sourceAction === 'authored_event' ||
                           opts.sourceAction === 'attended_event' ||
                           opts.sourceAction === 'attendance' ||
                           (p.targetEvent && opts.eventId === p.targetEvent) ||
                           opts.isPromiseEvent === true;
        if (!isAttended) {
          TS.warn(`PromiseManager: cannot complete promise '${id}' without explicit promise attendance token`);
          return false;
        }
        if (p.dueDay !== undefined && currentDay !== p.dueDay) {
          TS.warn(`PromiseManager: cannot complete promise '${id}' on day ${currentDay} (due day ${p.dueDay})`);
          return false;
        }
        if (p.slots && p.slots.length && p.slots.indexOf(currentSlot) < 0) {
          TS.warn(`PromiseManager: cannot complete promise '${id}' during slot '${currentSlot}' (due slots: ${p.slots.join(',')})`);
          return false;
        }
        if (p.place && currentLoc && currentLoc !== p.place) {
          TS.warn(`PromiseManager: cannot complete promise '${id}' at location '${currentLoc}' (due at '${p.place}')`);
          return false;
        }
      }

      p.status = 'completed';
      p.resolvedDay = currentDay;
      p.sourceAction = opts.sourceAction || 'attendance';

      // Run completion effects
      if (p.effectsOnComplete && p.effectsOnComplete.length) {
        p.effectsOnComplete.forEach(eff => TS.Effects.run(eff, { cause: 'promise_completed', promiseId: id }));
      }

      // Record meaningful contact
      if (p.owner && TS.Flow) {
        TS.Flow.recordMeaningfulContact(p.owner, 'promise', currentDay, gs.slot);
      }

      this._state().history.push({ id, status: 'completed', day: currentDay });
      gs.addJournal({
        key: `promise_comp_${id}`,
        day: currentDay,
        type: 'promise',
        title: `[Lời hứa hoàn thành] ${p.title}`,
        text: `Bạn đã giữ đúng hẹn với ${TS.Data.characters[p.owner]?.name || p.owner}: "${p.title}".`
      });
      gs.events.emit('promise_completed', { promise: p });
      return true;
    },

    miss(id) {
      const p = this.get(id);
      if (!p || p.status !== 'accepted') return false;
      p.status = 'missed';
      p.resolvedDay = TS.GameState.day;

      // Run miss effects (trust penalty, resentment, scars)
      if (p.effectsOnMiss && p.effectsOnMiss.length) {
        p.effectsOnMiss.forEach(eff => TS.Effects.run(eff, { cause: 'promise_missed', promiseId: id }));
      }

      // Record in journal
      const gs = TS.GameState;
      gs.addJournal({
        key: `promise_miss_${id}`,
        day: gs.day,
        type: 'promise_missed',
        title: `[Thất hứa] ${p.title}`,
        text: `Bạn đã thất hứa với ${TS.Data.characters[p.owner]?.name || p.owner}: "${p.title}".`
      });

      this._state().history.push({ id, status: 'missed', day: TS.GameState.day });
      TS.GameState.events.emit('promise_missed', { promise: p });
      return true;
    },

    conflictsWith(id) {
      const target = this.get(id) || (TS.Data.promises && TS.Data.promises[id]);
      if (!target) return null;
      const active = this.list('accepted');
      for (const p of active) {
        if (p.id === id) continue;
        if (p.dueDay === target.dueDay) {
          const overlap = p.slots.some(s => target.slots.indexOf(s) >= 0);
          if (overlap) return p;
        }
      }
      return null;
    },

    list(statusFilter) {
      const byId = this._state().byId;
      const all = Object.values(byId);
      const day = TS.GameState.day || 1;
      // Auto-expire offered promises whose deadline or offer window has passed
      all.forEach(p => {
        if (p.status === 'offered') {
          if ((p.dueDay !== undefined && day >= p.dueDay) || (p.offerUntilDay !== undefined && day > p.offerUntilDay)) {
            p.status = 'expired';
          }
        }
      });
      if (!statusFilter) return all;
      return all.filter(p => p.status === statusFilter);
    },

    resolveDeadlines(day, slotIndex) {
      const active = this.list('accepted');
      const SLOTS = TS.GameState.SLOTS || ['morning', 'afternoon', 'evening', 'night'];

      active.forEach(p => {
        // Missed if due day is in the past
        if (p.dueDay < day) {
          this.miss(p.id);
        } else if (p.dueDay === day) {
          // If on due day, check if all allowed slots have passed
          const maxSlotIdx = Math.max(...p.slots.map(s => SLOTS.indexOf(s)));
          if (slotIndex > maxSlotIdx) {
            this.miss(p.id);
          }
        }
      });
    },

    handleCommand(templateId, action, extra, ctx) {
      switch (action) {
        case 'offer': return this.offer(templateId);
        case 'accept': return this.accept(templateId);
        case 'decline': return this.decline(templateId);
        case 'cancel': return this.cancel(templateId, extra);
        case 'complete': return this.complete(templateId, Object.assign({ attendedPromise: templateId, sourceAction: 'authored_event' }, typeof extra === 'object' ? extra : {}));
        default: TS.warn(`PromiseManager: unknown action '${action}'`);
      }
    }
  };

  TS.PromiseManager = PromiseManager;
})(typeof window !== 'undefined' ? window : globalThis);
