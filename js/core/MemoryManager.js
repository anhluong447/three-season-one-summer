/* ============================================================================
 * MemoryManager.js  —  durable milestone memories, scars lifecycle & repair
 * Manages persistent memory records, narrative evidence hooks, and multi-step
 * relationship reconciliation without magical amnesia.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = (root.TS = root.TS || {});

  const SCAR_ALIASES = {
    clinic_abandonment: 'broken_promise',
    manuscript_neglect: 'breach_of_privacy',
    arcade_broken_trust: 'public_humiliation',
    broken_promise: 'clinic_abandonment',
    breach_of_privacy: 'manuscript_neglect',
    public_humiliation: 'arcade_broken_trust'
  };

  const MemoryManager = {
    SCAR_ALIASES,
    defaultState() {
      return {
        recorded: [],
        scars: { mira: {}, yuki: {}, rin: {} }
      };
    },

    get() {
      const gs = TS.GameState;
      if (!gs.memories) gs.memories = this.defaultState();
      if (!gs.memories.recorded) gs.memories.recorded = [];
      if (!gs.memories.scars) gs.memories.scars = { mira: {}, yuki: {}, rin: {} };
      return gs.memories;
    },

    record(id, details) {
      details = details || {};
      const state = this.get();
      if (state.recorded.some(m => m.id === id)) return; // Idempotent

      const memDefs = (TS.Data.memories && TS.Data.memories.memories) || {};
      const def = memDefs[id] || {};

      const entry = {
        id,
        name: def.name || id,
        desc: def.desc || '',
        heroine: details.heroine || def.heroine || null,
        day: details.day || TS.GameState.day,
        slot: details.slot || TS.GameState.slot,
        witnessed: details.witnessed !== undefined ? details.witnessed : true,
        participants: details.participants || []
      };

      state.recorded.push(entry);
      TS.GameState.events.emit('memory_recorded', entry);
      return entry;
    },

    has(id) {
      const state = this.get();
      return state.recorded.some(m => m.id === id);
    },

    addScar(heroine, scarId, originDay) {
      const state = this.get();
      if (!state.scars[heroine]) state.scars[heroine] = {};

      const scarDefs = (TS.Data.memories && TS.Data.memories.scars) || {};
      const def = scarDefs[scarId] || { severity: 2, repairSteps: ['acknowledgment', 'sincere_apology', 'consistent_presence'] };

      state.scars[heroine][scarId] = {
        id: scarId,
        name: def.name || scarId,
        severity: def.severity || 2,
        originDay: originDay || TS.GameState.day,
        acknowledged: false,
        repairStepIndex: 0,
        steps: (def.repairSteps || []).slice(),
        repaired: false,
        residualImpact: Math.max(1, (def.severity || 2) - 1)
      };

      // Sync with RelationshipManager if present
      if (TS.RelationshipManager) {
        TS.RelationshipManager.scar(heroine, scarId, def.severity || 2);
      }

      TS.GameState.events.emit('scar_added', { heroine, scarId });
      return state.scars[heroine][scarId];
    },

    getScar(heroine, scarId) {
      const state = this.get();
      const alias = SCAR_ALIASES[scarId];
      let s = (state.scars[heroine] && (state.scars[heroine][scarId] || (alias && state.scars[heroine][alias]))) || null;
      if (!s && TS.RelationshipManager) {
        const rel = TS.RelationshipManager.get(heroine);
        s = rel.scars && rel.scars.find(x => x.id === scarId || (alias && x.id === alias));
        if (s) {
          if (!s.steps) {
            const scarDefs = (TS.Data.memories && TS.Data.memories.scars) || {};
            const def = scarDefs[s.id] || scarDefs[scarId] || (alias && scarDefs[alias]) || {};
            s.steps = (def.repairSteps || ['acknowledgment', 'sincere_apology', 'consistent_presence']).slice();
          }
          if (s.repairStepIndex === undefined) s.repairStepIndex = 0;
          if (!state.scars[heroine]) state.scars[heroine] = {};
          state.scars[heroine][s.id] = s;
          if (s.id !== scarId) state.scars[heroine][scarId] = s;
        }
      }
      return s;
    },

    advanceRepair(heroine, scarId, step) {
      const scar = this.getScar(heroine, scarId);
      if (!scar) return { success: false, reason: 'no_such_scar' };
      if (scar.repaired) return { success: false, reason: 'already_repaired' };

      const currentExpected = scar.steps[scar.repairStepIndex];
      if (step && currentExpected && step !== currentExpected) {
        return { success: false, reason: 'wrong_step_order', expected: currentExpected };
      }

      if (scar.repairStepIndex === 0) scar.acknowledged = true;
      scar.repairStepIndex++;

      const isComplete = scar.repairStepIndex >= scar.steps.length;
      if (!isComplete) {
        if (TS.RelationshipManager) {
          const rel = TS.RelationshipManager.get(heroine);
          if (rel.status === 'strained' || rel.status === 'broken') {
            TS.RelationshipManager.transition(heroine, 'reconciling', 'reconciliation_started');
          }
        }
      } else {
        scar.repaired = true;
        const alias = SCAR_ALIASES[scarId];
        const state = this.get();
        if (alias && state.scars[heroine] && state.scars[heroine][alias]) {
          state.scars[heroine][alias].repaired = true;
          state.scars[heroine][alias].repairStepIndex = scar.repairStepIndex;
        }
        if (TS.RelationshipManager) {
          const rel = TS.RelationshipManager.get(heroine);
          if (rel.scars) {
            rel.scars.forEach(x => {
              if (x.id === scarId || (alias && x.id === alias) || x.id === scar.id) {
                x.repaired = true;
              }
            });
          }
          TS.RelationshipManager.apply(heroine, { trust: 25, security: 25, resentment: -25 }, 'reconciliation');
          if (rel.status === 'strained' || rel.status === 'broken' || rel.status === 'reconciling') {
            TS.RelationshipManager.transition(heroine, 'reconciled', 'scar_repaired');
          }
        }
        if (TS.RivalManager) {
          const r = TS.RivalManager.get(heroine);
          if (r.phase === 'fractured' || r.phase === 'threatening') {
            TS.RivalManager.setPhase(heroine, 'courting', 'scar_repaired');
          }
        }
        TS.GameState.addJournal({
          key: `scar_rep_${heroine}_${scarId}`,
          day: TS.GameState.day,
          type: 'reconciliation',
          title: `[Hàn gắn] Mối quan hệ được xoa dịu`,
          text: `Bạn và ${TS.Data.characters[heroine]?.name || heroine} đã cùng nhau vượt qua được vết thương "${scar.name || scarId}".`
        });
        TS.GameState.events.emit('scar_repaired', { heroine, scarId });
      }

      return {
        success: true,
        repaired: scar.repaired,
        currentStepIndex: scar.repairStepIndex,
        nextStep: scar.steps[scar.repairStepIndex] || null
      };
    }
  };

  TS.MemoryManager = MemoryManager;
})(typeof window !== 'undefined' ? window : globalThis);
