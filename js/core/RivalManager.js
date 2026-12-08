/* ============================================================================
 * RivalManager.js  —  deterministic, eligible rivalry progression (Kaito)
 * Tracks Kaito's phase, influence, interest, utility planning, and warnings
 * without punitive un-met escalation. Synchronizes compatibility flags (near, rival, lost).
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = (root.TS = root.TS || {});

  const PHASES = ['dormant', 'observing', 'courting', 'threatening', 'fractured', 'won', 'withdrawn'];

  const RivalManager = {
    PHASES,

    defaultState(h) {
      return {
        phase: 'dormant',
        interest: 0,
        influence: 0,
        intel: [],
        strategy: 'none',
        lastActionDay: null,
        lastAction: null,
        lastActionDays: {},
        warningCount: 0,
        warningDay: null,
        cooldownUntilDay: 0,
        lastDeescalatedDay: null,
        confrontationOutcome: null,
        daysInPhase: 0
      };
    },

    get(h) {
      const gs = TS.GameState;
      if (!gs.rival) gs.rival = {};
      if (!gs.rival[h]) gs.rival[h] = this.defaultState(h);
      if (!gs.rival[h].lastActionDays) gs.rival[h].lastActionDays = {};
      return gs.rival[h];
    },

    addIntel(h, factId) {
      const r = this.get(h);
      if (!r.intel) r.intel = [];
      if (r.intel.indexOf(factId) < 0) {
        r.intel.push(factId);
        TS.GameState.events.emit('kaito_intel_learned', { heroine: h, factId });
      }
    },

    hasIntel(h, factId) {
      const r = this.get(h);
      return !!(r.intel && r.intel.indexOf(factId) >= 0);
    },

    isEligible(h) {
      const gs = TS.GameState;
      const cfg = TS.Data.config || {};
      const threshold = cfg.attachmentThreshold !== undefined ? cfg.attachmentThreshold : 10;
      
      // Must have actually met heroine
      const hasMet = !!gs.flag('met_' + h);
      if (!hasMet) return false;

      // Must have formed initial attachment or meaningful contact
      const aff = (gs.affection && gs.affection[h]) || 0;
      const contactCount = (gs.meaningfulContact && gs.meaningfulContact[h] && gs.meaningfulContact[h].count) || 0;
      return aff >= threshold || contactCount >= 1;
    },

    recordMeaningfulContact(h, kind, day, slot) {
      const gs = TS.GameState;
      day = day !== undefined ? day : gs.day;
      slot = slot !== undefined ? slot : gs.slot;
      const actionId = `${day}_${slot}_${h}_${kind}`;

      if (!gs.meaningfulContact) gs.meaningfulContact = {};
      if (!gs.meaningfulContact[h]) {
        gs.meaningfulContact[h] = { count: 0, lastDay: null, history: [], processedActions: {} };
      }
      const mc = gs.meaningfulContact[h];
      if (!mc.processedActions) mc.processedActions = {};

      // Dedupe: avoid double counting repeated calls for identical action in same slot
      if (mc.processedActions[actionId]) {
        return;
      }
      mc.processedActions[actionId] = true;
      mc.count++;
      mc.lastDay = day;
      if (mc.history.length > 20) mc.history.shift();
      mc.history.push({ day, slot, kind, actionId });

      // Counterplay: player attention relieves Kaito influence
      const r = this.get(h);
      if (r.phase === 'courting' || r.phase === 'threatening' || r.phase === 'fractured') {
        const drop = kind === 'outing' ? 15 : (kind === 'event' ? 20 : 8);
        r.influence = Math.max(0, r.influence - drop);
        if (r.phase === 'threatening' && r.influence <= 40 && r.daysInPhase >= 1) {
          this.setPhase(h, 'courting', 'player_counterplay', day);
        } else if (r.phase === 'fractured' && r.influence < 40) {
          this.setPhase(h, 'courting', 'reconciliation_counterplay', day);
        }
      }
    },

    setPhase(h, newPhase, cause, day) {
      if (PHASES.indexOf(newPhase) < 0) {
        TS.warn(`RivalManager: unknown phase ${newPhase}`);
        return;
      }
      day = day !== undefined ? day : (TS.GameState.day || 1);
      const r = this.get(h);
      const oldPhase = r.phase;
      if (oldPhase === newPhase) return;

      // Handle de-escalation: prevent immediate relapse & allow multi-cycle escalation
      if ((oldPhase === 'threatening' || oldPhase === 'fractured') && newPhase === 'courting') {
        r.cooldownUntilDay = day + 3;
        r.lastDeescalatedDay = day;
        r.warningDay = null;
        r.warningCount = 0; // Reset for potential new warning cycle
      }

      r.phase = newPhase;
      r.daysInPhase = 0;
      this._syncFlags(h, newPhase);

      TS.GameState.events.emit('rival_phase_change', {
        heroine: h,
        oldPhase,
        newPhase,
        cause,
        day: TS.GameState.day
      });
    },

    _syncFlags(h, phase) {
      const gs = TS.GameState;
      if (phase === 'dormant' || phase === 'observing') {
        gs.clearFlag('near_' + h);
        gs.clearFlag('rival_' + h);
      } else if (phase === 'courting') {
        gs.setFlag('near_' + h, true);
        gs.clearFlag('rival_' + h);
      } else if (phase === 'threatening') {
        gs.setFlag('near_' + h, true);
        // Leave rival_h false during warning window
      } else if (phase === 'fractured') {
        gs.setFlag('near_' + h, true);
        gs.setFlag('rival_' + h, true);
      } else if (phase === 'won') {
        gs.setFlag('lost_' + h, true);
      } else if (phase === 'withdrawn') {
        gs.clearFlag('near_' + h);
        gs.clearFlag('rival_' + h);
      }
    },

    resolveConfrontation(h, outcome, day) {
      day = day !== undefined ? day : (TS.GameState.day || 1);
      const r = this.get(h);
      const gs = TS.GameState;

      if (outcome === 'win' || outcome === 'player_won') {
        r.confrontationOutcome = 'player_won';
        r.influence = Math.min(15, Math.max(0, r.influence - 70));
        r.interest = Math.max(0, r.interest - 40);
        r.cooldownUntilDay = day + 7;
        r.warningDay = null;
        r.warningCount = 0;
        this.setPhase(h, 'withdrawn', 'confrontation_win', day);
        gs.clearFlag('rival_' + h);
        gs.clearFlag('near_' + h);
        gs.setFlag('confrontation_won_' + h, true);
        gs.incFlag('pullcut_' + h, 2);

        if (TS.RelationshipManager) {
          TS.RelationshipManager.apply(h, { trust: 25, security: 25, resentment: -20 }, 'confrontation_win');
          const rel = TS.RelationshipManager.get(h);
          if (rel.status === 'broken' || rel.status === 'strained') {
            TS.RelationshipManager.transition(h, 'reconciling', 'confrontation_win');
          }
        }
      } else {
        r.confrontationOutcome = 'player_lost';
        r.influence = 100;
        this.setPhase(h, 'won', 'confrontation_lost', day);
        gs.setFlag('lost_' + h, true);
        gs.clearFlag('rival_' + h);

        if (TS.RelationshipManager) {
          TS.RelationshipManager.transition(h, 'broken', 'confrontation_loss');
        }
      }
    },

    /** Evaluate utility of a Kaito action candidate */
    evaluateActionUtility(h, actionId, actionDef, day) {
      const r = this.get(h);
      const gs = TS.GameState;
      const rm = TS.RelationshipManager;
      const rel = (rm && rm.get(h)) || { trust: 50, security: 50, resentment: 0 };
      const mc = (gs.meaningfulContact && gs.meaningfulContact[h]) || { lastDay: 0 };
      const neglectDays = mc.lastDay ? Math.max(0, day - mc.lastDay) : day;

      // 1. Phase check
      if (actionDef.allowedPhases && actionDef.allowedPhases.indexOf(r.phase) < 0) {
        return -999;
      }

      // 2. Knowledge / Intel prerequisite check
      if (actionDef.requiresIntel && actionDef.requiresIntel[h]) {
        const reqFact = actionDef.requiresIntel[h];
        if (!r.intel || r.intel.indexOf(reqFact) < 0) {
          return -999; // Kaito cannot act on secrets he doesn't know!
        }
      }

      // 3. Cooldown check
      const lastRanDay = (r.lastActionDays && r.lastActionDays[actionId]) || -99;
      if (day - lastRanDay <= actionDef.cooldownDays) {
        return -999;
      }

      // 4. Neglect & Resentment requirements
      if (actionDef.minNeglectDays && neglectDays < actionDef.minNeglectDays) return -999;
      if (actionDef.minPlayerResentment && rel.resentment < actionDef.minPlayerResentment) return -999;

      // 5. Withdraw action special requirements
      if (actionId === 'withdraw') {
        if (rel.trust < (actionDef.minPlayerTrust || 70) || neglectDays > (actionDef.maxPlayerNeglect || 0)) {
          return -999;
        }
      }

      // 6. Utility Calculation formula
      let utility = actionDef.baseUtility || 10;

      // Route compatibility bonus
      if (h === 'mira') {
        if (actionId === 'shared_interest') utility += 12;
        if (actionId === 'reliable_presence') utility += 14;
      } else if (h === 'yuki') {
        if (actionId === 'shared_interest') utility += 14;
        if (actionId === 'friendly_contact') utility += 10;
      } else if (h === 'rin') {
        if (actionId === 'social_positioning') utility += 16;
        if (actionId === 'suggest_doubt') utility += 12;
      }

      // Neglect & vulnerability scaling
      utility += neglectDays * 6;
      utility += rel.resentment * 0.25;
      utility += (100 - rel.security) * 0.2;
      utility += (r.intel ? r.intel.length * 3 : 0);
      utility -= (actionDef.cost || 1) * 4;

      // Deterministic tie-breaker
      utility += gs.rng.next() * 2;

      return Math.round(utility);
    },

    dailyTick(day) {
      const gs = TS.GameState;
      const cfg = TS.Data.config || {};
      const minEscDays = cfg.rivalryMinEscalationDays || 2;
      const heroines = TS.Data.heroineIds || ['mira', 'yuki', 'rin'];
      const actionsData = TS.Data.rival_actions || {};

      // Phase 1: Update eligibility & baseline public knowledge
      heroines.forEach(h => {
        if (gs.flag('lost_' + h)) {
          this.get(h).phase = 'won';
          return;
        }

        const r = this.get(h);
        // If player previously won confrontation or has confrontation_won flag or legacy pullcut without rival flag, keep withdrawn
        if (r.confrontationOutcome === 'player_won' || gs.flag('confrontation_won_' + h) || (gs.flag('pullcut_' + h) > 0 && !gs.flag('rival_' + h))) {
          if (r.phase !== 'withdrawn') {
            this.setPhase(h, 'withdrawn', 'confrontation_won', day);
          }
          return;
        }

        r.daysInPhase = (r.daysInPhase || 0) + 1;

        if (r.phase === 'dormant') {
          if (this.isEligible(h)) {
            this.setPhase(h, 'observing', 'eligible_attachment');
            r.interest = 15;
            r.influence = 5;
            // Public baseline knowledge only (Mira runs in public, Yuki in public library)
            if (h === 'mira') this.addIntel('mira', 'mira_training');
            if (h === 'yuki') this.addIntel('yuki', 'yuki_literature');
            // Rin's secrets (arcade, private lullaby) remain strictly UNKNOWN!
          }
        }
      });

      // Phase 2: Action Planning across all eligible heroines
      let candidates = [];
      heroines.forEach(h => {
        const r = this.get(h);
        if (r.phase === 'dormant' || r.phase === 'withdrawn' || r.phase === 'won') return;
        if (r.cooldownUntilDay && day < r.cooldownUntilDay) return;

        Object.keys(actionsData).forEach(actionId => {
          const actionDef = actionsData[actionId];
          const utility = this.evaluateActionUtility(h, actionId, actionDef, day);
          if (utility > 0) {
            candidates.push({ heroine: h, actionId, actionDef, utility });
          }
        });
      });

      // Sort descending by utility
      candidates.sort((a, b) => b.utility - a.utility);

      // Execute top action within daily budget (1 action/day)
      let budget = 1;
      for (const cand of candidates) {
        if (budget <= 0) break;
        budget--;

        const { heroine, actionId, actionDef } = cand;
        const r = this.get(heroine);

        r.interest = Math.min(100, r.interest + (actionDef.interestGain || 5));
        r.influence = Math.min(100, r.influence + (actionDef.influenceGain || 5));
        r.lastActionDay = day;
        r.lastAction = actionId;
        if (!r.lastActionDays) r.lastActionDays = {};
        r.lastActionDays[actionId] = day;

        // Apply relationship damages if any
        if (actionDef.securityDamage && TS.RelationshipManager) {
          TS.RelationshipManager.apply(heroine, { security: actionDef.securityDamage }, 'kaito_reliable_presence');
        }
        if (actionDef.trustDamage && TS.RelationshipManager) {
          TS.RelationshipManager.apply(heroine, { trust: actionDef.trustDamage }, 'kaito_suggest_doubt');
        }

        // Add journal observation with title
        if (actionDef.journalEntry && actionDef.journalEntry[heroine]) {
          gs.addJournal({
            key: `kaito_act_${heroine}_${day}`,
            day,
            type: 'rival_action',
            title: '[Động thái] Kaito',
            text: actionDef.journalEntry[heroine]
          });
        }

        if (actionId === 'withdraw') {
          this.setPhase(heroine, 'withdrawn', 'voluntary_withdrawal');
        }

        gs.events.emit('kaito_action', {
          heroine,
          actionId,
          day,
          utility: cand.utility,
          influence: r.influence,
          phase: r.phase
        });
      }

      // Phase 3: Phase progression based on influence and warnings
      heroines.forEach(h => {
        const r = this.get(h);
        if (r.phase === 'dormant' || r.phase === 'withdrawn' || r.phase === 'won') {
          this._syncFlags(h, r.phase);
          return;
        }
        if (r.confrontationOutcome === 'player_won') {
          this._syncFlags(h, 'withdrawn');
          return;
        }
        if (r.cooldownUntilDay && day < r.cooldownUntilDay) return;

        const mc = (gs.meaningfulContact && gs.meaningfulContact[h]) || { lastDay: 0 };
        const neglectDays = mc.lastDay ? Math.max(0, day - mc.lastDay) : day;

        if (r.phase === 'observing') {
          if (r.influence >= 25 && r.daysInPhase >= minEscDays) {
            this.setPhase(h, 'courting', 'observing_escalation');
          }
        } else if (r.phase === 'courting') {
          const warningInterval = cfg.rivalryWarningIntervalDays !== undefined ? cfg.rivalryWarningIntervalDays : minEscDays;
          if (r.influence >= 50 && r.daysInPhase >= warningInterval) {
            r.warningCount = (r.warningCount || 0) + 1;
            r.warningDay = day;
            r.lastActionDay = day;
            gs.addJournal({
              key: `kaito_warn_${h}_d${day}`,
              day,
              type: 'warning',
              title: `[Cảnh báo] Kaito tiếp cận ${TS.Data.characters[h]?.name || h}`,
              text: `Kaito dạo này thường xuyên xuất hiện thân thiết quanh ${TS.Data.characters[h]?.name || h}. Hãy chú ý dành thời gian bên cô ấy.`
            });
            this.setPhase(h, 'threatening', 'warning_issued');
          }
        } else if (r.phase === 'threatening') {
          // Warning response window: at least counterplayWindow days must elapse
          const counterplayWindow = cfg.rivalryCounterplayWindowDays !== undefined ? cfg.rivalryCounterplayWindowDays : minEscDays;
          const daysSinceWarning = r.warningDay ? Math.max(0, day - r.warningDay) : r.daysInPhase;
          if (r.influence >= 75 && neglectDays >= 3 && r.daysInPhase >= counterplayWindow && daysSinceWarning >= counterplayWindow) {
            this.setPhase(h, 'fractured', 'neglect_timeout');
            gs.setFlag('warned_rival_' + h, true);
          }
        } else if (r.phase === 'fractured') {
          gs.setFlag('rival_' + h, true);
        }

        this._syncFlags(h, r.phase);
      });
    },

    getCounterplayInterval(h) {
      const r = this.get(h);
      const cfg = TS.Data.config || {};
      const windowDays = cfg.rivalryCounterplayWindowDays !== undefined ? cfg.rivalryCounterplayWindowDays : 2;
      const daysSinceWarning = r.warningDay ? Math.max(0, (TS.GameState.day || 1) - r.warningDay) : r.daysInPhase;
      const daysRemaining = Math.max(0, windowDays - daysSinceWarning);
      return {
        warningDay: r.warningDay,
        windowDays,
        daysSinceWarning,
        daysRemaining,
        inCounterplayWindow: r.phase === 'threatening' && daysRemaining > 0,
        canFracture: daysRemaining === 0
      };
    }
  };

  TS.RivalManager = RivalManager;
})(typeof window !== 'undefined' ? window : globalThis);
