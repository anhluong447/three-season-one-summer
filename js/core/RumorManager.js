/* ============================================================================
 * RumorManager.js  —  grounded rumor propagation network & misinformation
 * Tracks active rumors, believable diffusion along villager adjacency edges,
 * evidence debunking, and Kaito intel discoveries.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = (root.TS = root.TS || {});

  const RumorManager = {
    defaultState() {
      return {
        active: [],
        knownByPlayer: [],
        history: []
      };
    },

    get() {
      const gs = TS.GameState;
      if (!gs.rumors) gs.rumors = this.defaultState();
      if (!gs.rumors.active) gs.rumors.active = [];
      if (!gs.rumors.knownByPlayer) gs.rumors.knownByPlayer = [];
      if (!gs.rumors.history) gs.rumors.history = [];
      return gs.rumors;
    },

    spawn(templateId, day) {
      day = day || TS.GameState.day || 1;
      const templates = TS.Data.rumor_templates || {};
      const tpl = templates[templateId];
      if (!tpl) {
        TS.warn(`RumorManager: unknown template ${templateId}`);
        return null;
      }

      const state = this.get();
      if (state.active.some(r => r.templateId === templateId && !r.resolved)) {
        return null; // Already active
      }

      const rumor = {
        id: templateId + '_d' + day,
        templateId,
        origin: tpl.origin,
        subjects: (tpl.subjects || []).slice(),
        claim: tpl.claim,
        truth: tpl.truth || 'partial',
        sourceNpc: tpl.sourceNpc,
        strength: tpl.initialStrength || 50,
        createdDay: day,
        expiresDay: day + (tpl.lifetime || 6),
        heardBy: [tpl.sourceNpc],
        believedBy: [tpl.sourceNpc],
        resolved: false,
        debunked: false
      };

      state.active.push(rumor);
      state.history.push({ day, type: 'spawn', id: rumor.id });
      TS.GameState.events.emit('rumor_spawned', rumor);
      return rumor;
    },

    learnByPlayer(rumorId) {
      const state = this.get();
      // Match either instance ID or template ID
      const rumor = state.active.find(r => r.id === rumorId || r.templateId === rumorId);
      const instId = rumor ? rumor.id : rumorId;
      const tplId = rumor ? rumor.templateId : rumorId;

      if (state.knownByPlayer.indexOf(instId) < 0) state.knownByPlayer.push(instId);
      if (state.knownByPlayer.indexOf(tplId) < 0) state.knownByPlayer.push(tplId);

      const tpl = (TS.Data.rumor_templates || {})[tplId] || {};
      const gs = TS.GameState;
      gs.addJournal({
        key: `rumor_learn_${tplId}`,
        day: gs.day,
        type: 'rumor',
        title: '[Tin đồn] Lời xì xào trong thị trấn',
        text: tpl.text || (rumor && rumor.text) || tpl.claim || tplId
      });
      gs.events.emit('rumor_learned_by_player', { rumorId: instId, templateId: tplId });
    },

    debunk(rumorId, evidenceItem) {
      const state = this.get();
      const rumor = state.active.find(r => (r.id === rumorId || r.templateId === rumorId) && !r.resolved);
      if (!rumor) return { success: false, reason: 'not_found' };

      const tpl = (TS.Data.rumor_templates || {})[rumor.templateId] || {};

      // Invariant: True rumors cannot be erased or debunked as false!
      if (rumor.truth === 'true') {
        return { success: false, reason: 'cannot_debunk_truth' };
      }

      if (tpl.debunkableWith && tpl.debunkableWith !== evidenceItem) {
        return { success: false, reason: 'invalid_evidence' };
      }

      rumor.resolved = true;
      rumor.debunked = true;
      rumor.strength = 0;

      // Restore psychological trust to subjects
      rumor.subjects.forEach(subj => {
        if (TS.Data.characters && TS.Data.characters[subj] && TS.RelationshipManager) {
          TS.RelationshipManager.apply(subj, { trust: 15, security: 15, resentment: -10 }, 'rumor_debunked');
        }
      });

      const gs = TS.GameState;
      gs.addJournal({
        key: `rumor_debunk_${rumor.templateId}`,
        day: gs.day,
        type: 'rumor_resolved',
        title: '[Đính chính] Tin đồn thất thiệt đã được làm sáng tỏ',
        text: `Tin đồn thất thiệt "${tpl.claim || rumor.templateId}" đã được làm sáng tỏ bằng chứng cứ xác thực.`
      });

      gs.events.emit('rumor_debunked', { rumorId: rumor.id, templateId: rumor.templateId, evidenceItem });
      return { success: true };
    },

    dailyTick(day) {
      const state = this.get();
      const network = (TS.Data.villager_network && TS.Data.villager_network.edges) || [];
      const templates = TS.Data.rumor_templates || {};

      // 1. Expire outdated rumors
      state.active.forEach(r => {
        if (!r.resolved && day > r.expiresDay) {
          r.resolved = true;
          TS.GameState.events.emit('rumor_expired', { id: r.id });
        }
      });

      // 2. Propagate active rumors along network edges
      state.active.forEach(r => {
        if (r.resolved) return;

        const tpl = templates[r.templateId] || {};
        const currentlyHeard = r.heardBy.slice();

        currentlyHeard.forEach(speaker => {
          network.forEach(edge => {
            let neighbor = null;
            if (edge.from === speaker && r.heardBy.indexOf(edge.to) < 0) {
              neighbor = edge.to;
            } else if (edge.to === speaker && r.heardBy.indexOf(edge.from) < 0) {
              neighbor = edge.from;
            }

            if (neighbor) {
              // Deterministic transmission roll
              const prob = (edge.weight || 0.5) * (r.strength / 100);
              if (TS.GameState.rng.next() < prob) {
                r.heardBy.push(neighbor);

                // Belief check
                const beliefProb = r.truth === 'false' ? 0.45 : (r.truth === 'true' ? 0.85 : 0.65);
                if (TS.GameState.rng.next() < beliefProb) {
                  r.believedBy.push(neighbor);

                  // If Kaito hears and believes, check intel unlock
                  if (neighbor === 'kaito' && tpl.kaitoIntelUnlock && TS.RivalManager) {
                    const unlock = tpl.kaitoIntelUnlock;
                    TS.RivalManager.addIntel(unlock.heroine, unlock.fact);
                  }

                  // If heroine hears and believes damaging rumors about self/player
                  if (tpl.effectsOnBelief && tpl.effectsOnBelief[neighbor] && TS.RelationshipManager) {
                    TS.RelationshipManager.apply(neighbor, tpl.effectsOnBelief[neighbor], 'rumor_belief');
                  }
                }
              }
            }
          });
        });

        // Natural decay
        r.strength = Math.max(0, r.strength - 6);
      });
    }
  };

  TS.RumorManager = RumorManager;
})(typeof window !== 'undefined' ? window : globalThis);
