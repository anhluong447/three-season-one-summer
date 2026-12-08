/* ============================================================================
 * WorldTick.js  —  single deterministic daily time-advance pipeline
 * Orchestrates rival actions, relationship decay/neglect, promises, and rumors
 * when advancing to a new day.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = (root.TS = root.TS || {});

  const WorldTick = {
    onNewDay(day) {
      const gs = TS.GameState;

      // 1. Resolve due promises (Phase P3)
      if (TS.PromiseManager && typeof TS.PromiseManager.resolveDeadlines === 'function') {
        TS.PromiseManager.resolveDeadlines(day, 0);

        // Organic narrative promise offers gated on story milestones or relationship depth
        if ((gs.flag('knows_knee') || gs.flag('mira_e3_done') || gs.flag('ev_mira_e3')) && day >= 6 && day <= 11 && !TS.PromiseManager.get('promise_mira_clinic_01')) {
          TS.PromiseManager.offer('promise_mira_clinic_01');
        }
        if ((gs.flag('knows_novel') || gs.flag('yuki_arc_done') || gs.flag('ev_yuki_e4')) && day >= 8 && day <= 12 && !TS.PromiseManager.get('promise_yuki_manuscript_01')) {
          TS.PromiseManager.offer('promise_yuki_manuscript_01');
        }
        if ((gs.flag('rin_arcade_secret') || gs.flag('ev_rin_e1') || gs.flag('rin_e1_done')) && day >= 6 && day <= 10 && !TS.PromiseManager.get('promise_rin_arcade_01')) {
          TS.PromiseManager.offer('promise_rin_arcade_01');
        }

        // Additional organic invitations for met heroines
        if (gs.flag('mira_e3_done') && day >= 12 && day <= 15 && !TS.PromiseManager.get('promise_mira_dawn_jog_01')) {
          TS.PromiseManager.offer('promise_mira_dawn_jog_01');
        }
        if (gs.flag('knows_family_pressure') && day >= 11 && day <= 14 && !TS.PromiseManager.get('promise_rin_recital_support_01')) {
          TS.PromiseManager.offer('promise_rin_recital_support_01');
        }
        if (gs.flag('knows_novel') && day >= 13 && day <= 16 && !TS.PromiseManager.get('promise_yuki_lighthouse_01')) {
          TS.PromiseManager.offer('promise_yuki_lighthouse_01');
        }
        // Authored paired Day-14 dilemma: both invitations can be accepted,
        // visibly flagged as a calendar conflict. Never auto-accept either.
        if (day >= 10 && day <= 13 && gs.flag('met_mira') && gs.flag('met_rin') &&
            (gs.affection.mira || 0) >= 25 && (gs.affection.rin || 0) >= 25) {
          if (!TS.PromiseManager.get('promise_conflict_mira_day14')) TS.PromiseManager.offer('promise_conflict_mira_day14');
          if (!TS.PromiseManager.get('promise_conflict_rin_day14')) TS.PromiseManager.offer('promise_conflict_rin_day14');
        }
      }

      // 2. Update relationship metrics & neglect (Phase P2)
      if (TS.RelationshipManager && typeof TS.RelationshipManager.dailyTick === 'function') {
        TS.RelationshipManager.dailyTick(day);
      }

      // 3. Plan & resolve rival actions (Phase P1 / P4)
      if (TS.RivalManager && typeof TS.RivalManager.dailyTick === 'function') {
        TS.RivalManager.dailyTick(day);
      }

      // 4. Propagate eligible rumors & organic rumor spawns (Phase P5)
      if (TS.RumorManager) {
        const hist = TS.RumorManager.get().history || [];
        if (day === 8 && gs.flag('met_yuki') && !hist.some(h => h.id && h.id.startsWith('rumor_yuki_plagiarism'))) {
          TS.RumorManager.spawn('rumor_yuki_plagiarism', 8);
        } else if (day === 12 && gs.flag('met_mira') && !hist.some(h => h.id && h.id.startsWith('rumor_mira_injury'))) {
          TS.RumorManager.spawn('rumor_mira_injury', 12);
        } else if (day === 15 && gs.flag('met_rin') && (gs.flag('rin_arcade_outing') || gs.flag('witnessed_arcade_outing')) && !hist.some(h => h.id && h.id.startsWith('rumor_rin_arcade'))) {
          TS.RumorManager.spawn('rumor_rin_arcade', 15);
        }

        if (typeof TS.RumorManager.dailyTick === 'function') {
          TS.RumorManager.dailyTick(day);
        }
      }

      // Emit tick completion
      gs.events.emit('day_tick', { day });
    }
  };

  TS.WorldTick = WorldTick;
})(typeof window !== 'undefined' ? window : globalThis);
