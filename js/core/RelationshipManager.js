/* ============================================================================
 * RelationshipManager.js  —  psychological dimensions (trust, security, resentment)
 * Manages 4-dimensional relationship metrics, scars, and status transitions
 * with atomic clamping and data-driven profiles.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = (root.TS = root.TS || {});

  const STATUSES = ['unmet', 'acquaintance', 'close', 'dating', 'strained', 'broken', 'reconciling', 'reconciled', 'tentative', 'closure', 'lost'];
  const METRICS = ['trust', 'security', 'resentment'];

  const RelationshipManager = {
    STATUSES,
    METRICS,

    defaultState(h) {
      return {
        trust: 50,
        security: 50,
        resentment: 0,
        commitment: 'none',
        status: 'unmet',
        scars: [],
        lastMeaningfulContactDay: null,
        neglectDays: 0,
        lastRepairedDay: null
      };
    },

    get(h) {
      const gs = TS.GameState;
      if (!gs.relationship) gs.relationship = {};
      if (!gs.relationship[h]) gs.relationship[h] = this.defaultState(h);
      return gs.relationship[h];
    },

    /** Apply deltas to trust, security, resentment with atomic clamping [0, 100] */
    apply(h, deltas, cause, context) {
      if (!h || !deltas) return;
      const rel = this.get(h);
      const before = { trust: rel.trust, security: rel.security, resentment: rel.resentment };

      if (deltas.trust !== undefined) {
        let delta = Number(deltas.trust) || 0;
        // Diminishing returns if recovering from high resentment
        if (delta > 0 && rel.resentment > 50) {
          delta = Math.ceil(delta * 0.6);
        }
        rel.trust = TS.util.clamp(Math.round(rel.trust + delta), 0, 100);
      }

      if (deltas.security !== undefined) {
        const delta = Number(deltas.security) || 0;
        rel.security = TS.util.clamp(Math.round(rel.security + delta), 0, 100);
      }

      if (deltas.resentment !== undefined) {
        const delta = Number(deltas.resentment) || 0;
        rel.resentment = TS.util.clamp(Math.round(rel.resentment + delta), 0, 100);
      }

      const changed = rel.trust !== before.trust || rel.security !== before.security || rel.resentment !== before.resentment;
      if (changed) {
        TS.GameState.events.emit('relationship_change', {
          heroine: h,
          before,
          after: { trust: rel.trust, security: rel.security, resentment: rel.resentment },
          cause: cause || 'direct',
          context: context || {}
        });
      }
      return rel;
    },

    recordContact(h, context) {
      if (!h) return;
      const rel = this.get(h);
      const day = (context && context.day) || TS.GameState.day;
      rel.lastMeaningfulContactDay = day;
      rel.neglectDays = 0;

      // First meeting automatically moves status from unmet to acquaintance
      if (rel.status === 'unmet') {
        this.transition(h, 'acquaintance', 'first_contact');
      }
    },

    transition(h, newStatus, cause) {
      if (STATUSES.indexOf(newStatus) < 0) {
        TS.warn(`RelationshipManager: unknown status '${newStatus}'`);
        return;
      }
      const rel = this.get(h);
      const oldStatus = rel.status;
      if (oldStatus === newStatus) return;

      // Invariants: lost cannot jump directly to dating
      if (oldStatus === 'lost' && (newStatus === 'dating' || newStatus === 'close')) {
        TS.warn(`RelationshipManager: cannot transition from 'lost' to '${newStatus}' without reconciliation`);
        return;
      }

      rel.status = newStatus;
      this._syncCompatibilityFlags(h, newStatus);

      TS.GameState.events.emit('relationship_status_change', {
        heroine: h,
        oldStatus,
        newStatus,
        cause: cause || 'scripted',
        day: TS.GameState.day
      });
    },

    _syncCompatibilityFlags(h, status) {
      const gs = TS.GameState;
      if (status === 'lost') {
        gs.setFlag('lost_' + h, true);
        gs.clearFlag('romance_' + h);
        const anyDating = Object.keys(gs.relationships || {}).some(other => other !== h && gs.relationships[other].status === 'dating');
        if (!anyDating) gs.clearFlag('committed');
      } else if (status === 'dating') {
        gs.setFlag('romance_' + h, true);
        gs.setFlag('committed', true);
      } else if (status === 'broken') {
        gs.clearFlag('romance_' + h);
        const anyDating = Object.keys(gs.relationships || {}).some(other => other !== h && gs.relationships[other].status === 'dating');
        if (!anyDating) gs.clearFlag('committed');
      } else if (status === 'acquaintance' || status === 'close') {
        gs.setFlag('met_' + h, true);
      }
    },

    scar(h, scarId, severity) {
      if (!h || !scarId) return;
      const rel = this.get(h);
      if (!rel.scars) rel.scars = [];
      const scarDefs = (TS.Data.memories && TS.Data.memories.scars) || {};
      const def = scarDefs[scarId] || {};
      const steps = (def.repairSteps && def.repairSteps.slice()) || ['acknowledgment', 'sincere_apology', 'consistent_presence'];

      let s = rel.scars.find(x => x.id === scarId);
      if (s) {
        s.severity = Math.max(s.severity, severity || 1);
      } else {
        s = {
          id: scarId,
          name: def.name || scarId,
          severity: severity || def.severity || 1,
          originDay: TS.GameState.day,
          acknowledged: false,
          repairStepIndex: 0,
          steps,
          repaired: false,
          residualImpact: Math.max(1, (severity || def.severity || 1) - 1)
        };
        rel.scars.push(s);
        // Scars inherently reduce trust and increase resentment
        this.apply(h, { trust: -10, resentment: 15 }, 'scar_formed', { scarId });
        if (rel.status === 'acquaintance' || rel.status === 'close' || rel.status === 'dating') {
          this.transition(h, 'strained', 'scar_formed');
        }
      }

      // Sync into MemoryManager store without destroying existing progress
      if (TS.MemoryManager) {
        const memScars = TS.MemoryManager.get().scars;
        if (!memScars[h]) memScars[h] = {};
        if (!memScars[h][scarId]) {
          memScars[h][scarId] = s;
        } else {
          s.repairStepIndex = memScars[h][scarId].repairStepIndex;
          s.repaired = memScars[h][scarId].repaired;
          s.steps = memScars[h][scarId].steps;
        }
      }
    },

    hasScar(h, scarId) {
      const rel = this.get(h);
      if (!rel.scars || !rel.scars.length) return false;
      if (!scarId) return rel.scars.some(s => !s.repaired);
      const mm = TS.MemoryManager;
      const alias = mm && mm.SCAR_ALIASES && mm.SCAR_ALIASES[scarId];
      return !!rel.scars.some(s => (s.id === scarId || (alias && s.id === alias)) && !s.repaired);
    },

    summary(h) {
      const rel = this.get(h);
      const profiles = TS.Data.relationship_profiles || {};
      const prof = profiles[h] || {};
      const desc = prof.descriptions || {};

      if (rel.status === 'unmet') return 'Chưa từng gặp mặt.';
      if (rel.status === 'lost') return 'Mối quan hệ đã tan vỡ hoàn toàn.';
      if (rel.resentment >= 60) return desc.resentful || 'Cô ấy đang cảm thấy tổn thương và phẫn nộ.';
      if (rel.trust <= 30) return desc.guarded || 'Cô ấy tỏ ra vô cùng dè dặt và thận trọng.';
      if (rel.security <= 30) return desc.insecure || 'Cô ấy cảm thấy bất an và không chắc về tương lai.';
      if (rel.trust >= 80 && rel.security >= 75) return desc.deepTrust || 'Cô ấy hoàn toàn mở lòng và tin tưởng bạn tuyệt đối.';
      return desc.warm || 'Mối quan hệ đang tiến triển ấm áp và chân thành.';
    },

    dailyTick(day) {
      const gs = TS.GameState;
      const heroines = TS.Data.heroineIds || ['mira', 'yuki', 'rin'];

      heroines.forEach(h => {
        const rel = this.get(h);
        if (rel.status === 'unmet' || rel.status === 'lost') return;

        if (rel.lastMeaningfulContactDay !== null) {
          rel.neglectDays = Math.max(0, day - rel.lastMeaningfulContactDay);
        } else {
          rel.neglectDays = day;
        }

        // Pacing effects of neglect:
        // Neglected 2+ days: subtle loss of security
        if (rel.neglectDays >= 2) {
          this.apply(h, { security: -3 }, 'daily_neglect');
        }
        // Neglected 4+ days: resentment builds
        if (rel.neglectDays >= 4) {
          this.apply(h, { resentment: 4, security: -4 }, 'prolonged_neglect');
        }
        // Gradual healing of mild resentment if not neglected
        if (rel.neglectDays === 0 && rel.resentment > 0) {
          this.apply(h, { resentment: -2 }, 'natural_healing');
        }
      });
    }
  };

  TS.RelationshipManager = RelationshipManager;
})(typeof window !== 'undefined' ? window : globalThis);
