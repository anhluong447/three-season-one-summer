/** Deterministic Kaito rivalry progression (`js/core/RivalManager.js`). */

import type { SocialHost } from '../game/host';
import type { RivalStateData } from '../session/state';
import type { RivalAction } from '../content/types';

export const RIVAL_PHASES = [
  'dormant',
  'observing',
  'courting',
  'threatening',
  'fractured',
  'won',
  'withdrawn',
] as const;

interface Candidate {
  heroine: string;
  actionId: string;
  actionDef: RivalAction;
  utility: number;
}

export class RivalService {
  constructor(private readonly host: SocialHost) {}

  private get state() {
    return this.host.state;
  }

  defaultState(): RivalStateData {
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
      daysInPhase: 0,
    };
  }

  get(heroine: string): RivalStateData {
    let rival = this.state.rival[heroine];
    if (!rival) {
      rival = this.defaultState();
      this.state.rival[heroine] = rival;
    }
    if (!rival.lastActionDays) rival.lastActionDays = {};
    return rival;
  }

  addIntel(heroine: string, factId: string): void {
    const rival = this.get(heroine);
    if (!rival.intel) rival.intel = [];
    if (rival.intel.indexOf(factId) < 0) {
      rival.intel.push(factId);
      this.host.emit('kaito_intel_learned', { heroine, factId });
    }
  }

  hasIntel(heroine: string, factId: string): boolean {
    const rival = this.get(heroine);
    return !!(rival.intel && rival.intel.indexOf(factId) >= 0);
  }

  isEligible(heroine: string): boolean {
    const config = this.host.catalog.config;
    const threshold = config.attachmentThreshold !== undefined ? config.attachmentThreshold : 10;
    if (!this.state.flag('met_' + heroine)) return false;
    const affection = this.state.affection[heroine] || 0;
    const contactCount = this.state.meaningfulContact[heroine]?.count || 0;
    return affection >= threshold || contactCount >= 1;
  }

  recordMeaningfulContact(heroine: string, kind: string, day?: number, slot?: number): void {
    const actualDay = day !== undefined ? day : this.state.day;
    const actualSlot = slot !== undefined ? slot : this.state.slot;
    const actionId = `${actualDay}_${actualSlot}_${heroine}_${kind}`;
    if (!this.state.meaningfulContact[heroine]) {
      this.state.meaningfulContact[heroine] = {
        count: 0,
        lastDay: null,
        history: [],
        processedActions: {},
      };
    }
    const contact = this.state.meaningfulContact[heroine]!;
    if (!contact.processedActions) contact.processedActions = {};
    if (contact.processedActions[actionId]) return;
    contact.processedActions[actionId] = true;
    contact.count++;
    contact.lastDay = actualDay;
    if (contact.history.length > 20) contact.history.shift();
    contact.history.push({ day: actualDay, slot: actualSlot, kind, actionId });

    const rival = this.get(heroine);
    if (rival.phase === 'courting' || rival.phase === 'threatening' || rival.phase === 'fractured') {
      const drop = kind === 'outing' ? 15 : kind === 'event' ? 20 : 8;
      rival.influence = Math.max(0, rival.influence - drop);
      if (rival.phase === 'threatening' && rival.influence <= 40 && rival.daysInPhase >= 1) {
        this.setPhase(heroine, 'courting', 'player_counterplay', actualDay);
      } else if (rival.phase === 'fractured' && rival.influence < 40) {
        this.setPhase(heroine, 'courting', 'reconciliation_counterplay', actualDay);
      }
    }
  }

  setPhase(heroine: string, newPhase: string, cause?: string, day?: number): void {
    if (RIVAL_PHASES.indexOf(newPhase as (typeof RIVAL_PHASES)[number]) < 0) {
      this.host.warn(`RivalManager: unknown phase ${newPhase}`);
      return;
    }
    const actualDay = day !== undefined ? day : this.state.day || 1;
    const rival = this.get(heroine);
    const oldPhase = rival.phase;
    if (oldPhase === newPhase) return;
    if ((oldPhase === 'threatening' || oldPhase === 'fractured') && newPhase === 'courting') {
      rival.cooldownUntilDay = actualDay + 3;
      rival.lastDeescalatedDay = actualDay;
      rival.warningDay = null;
      rival.warningCount = 0;
    }
    rival.phase = newPhase;
    rival.daysInPhase = 0;
    this.syncFlags(heroine, newPhase);
    this.host.emit('rival_phase_change', {
      heroine,
      oldPhase,
      newPhase,
      cause,
      day: this.state.day,
    });
  }

  private syncFlags(heroine: string, phase: string): void {
    if (phase === 'dormant' || phase === 'observing') {
      this.host.clearFlag('near_' + heroine);
      this.host.clearFlag('rival_' + heroine);
    } else if (phase === 'courting') {
      this.host.setFlag('near_' + heroine, true);
      this.host.clearFlag('rival_' + heroine);
    } else if (phase === 'threatening') {
      this.host.setFlag('near_' + heroine, true);
    } else if (phase === 'fractured') {
      this.host.setFlag('near_' + heroine, true);
      this.host.setFlag('rival_' + heroine, true);
    } else if (phase === 'won') {
      this.host.setFlag('lost_' + heroine, true);
    } else if (phase === 'withdrawn') {
      this.host.clearFlag('near_' + heroine);
      this.host.clearFlag('rival_' + heroine);
    }
  }

  resolveConfrontation(heroine: string, outcome: string, day?: number): void {
    const actualDay = day !== undefined ? day : this.state.day || 1;
    const rival = this.get(heroine);
    if (outcome === 'win' || outcome === 'player_won') {
      rival.confrontationOutcome = 'player_won';
      rival.influence = Math.min(15, Math.max(0, rival.influence - 70));
      rival.interest = Math.max(0, rival.interest - 40);
      rival.cooldownUntilDay = actualDay + 7;
      rival.warningDay = null;
      rival.warningCount = 0;
      this.setPhase(heroine, 'withdrawn', 'confrontation_win', actualDay);
      this.host.clearFlag('rival_' + heroine);
      this.host.clearFlag('near_' + heroine);
      this.host.setFlag('confrontation_won_' + heroine, true);
      this.host.incFlag('pullcut_' + heroine, 2);
      this.host.relationship.apply(heroine, { trust: 25, security: 25, resentment: -20 }, 'confrontation_win');
      const relationship = this.host.relationship.get(heroine);
      if (relationship.status === 'broken' || relationship.status === 'strained') {
        this.host.relationship.transition(heroine, 'reconciling', 'confrontation_win');
      }
    } else {
      rival.confrontationOutcome = 'player_lost';
      rival.influence = 100;
      this.setPhase(heroine, 'won', 'confrontation_lost', actualDay);
      this.host.setFlag('lost_' + heroine, true);
      this.host.clearFlag('rival_' + heroine);
      this.host.relationship.transition(heroine, 'broken', 'confrontation_loss');
    }
  }

  evaluateActionUtility(heroine: string, actionId: string, actionDef: RivalAction, day: number): number {
    const rival = this.get(heroine);
    const relationship = this.host.relationship.get(heroine);
    const contact = this.state.meaningfulContact[heroine] ?? { lastDay: 0 };
    const neglectDays = contact.lastDay ? Math.max(0, day - contact.lastDay) : day;

    if (actionDef.allowedPhases && actionDef.allowedPhases.indexOf(rival.phase) < 0) return -999;
    if (actionDef.requiresIntel?.[heroine]) {
      const required = actionDef.requiresIntel[heroine]!;
      if (!rival.intel || rival.intel.indexOf(required) < 0) return -999;
    }
    const lastRanDay = rival.lastActionDays?.[actionId] || -99;
    if (day - lastRanDay <= (actionDef.cooldownDays ?? 0)) return -999;
    if (actionDef.minNeglectDays && neglectDays < actionDef.minNeglectDays) return -999;
    if (actionDef.minPlayerResentment && relationship.resentment < actionDef.minPlayerResentment) return -999;
    if (actionId === 'withdraw') {
      if (
        relationship.trust < (actionDef.minPlayerTrust || 70) ||
        neglectDays > (actionDef.maxPlayerNeglect ?? 0)
      ) {
        return -999;
      }
    }

    let utility = actionDef.baseUtility || 10;
    if (heroine === 'mira') {
      if (actionId === 'shared_interest') utility += 12;
      if (actionId === 'reliable_presence') utility += 14;
    } else if (heroine === 'yuki') {
      if (actionId === 'shared_interest') utility += 14;
      if (actionId === 'friendly_contact') utility += 10;
    } else if (heroine === 'rin') {
      if (actionId === 'social_positioning') utility += 16;
      if (actionId === 'suggest_doubt') utility += 12;
    }
    utility += neglectDays * 6;
    utility += relationship.resentment * 0.25;
    utility += (100 - relationship.security) * 0.2;
    utility += rival.intel ? rival.intel.length * 3 : 0;
    utility -= (actionDef.cost || 1) * 4;
    utility += this.state.rng.next() * 2;
    return Math.round(utility);
  }

  dailyTick(day: number): void {
    const config = this.host.catalog.config;
    const minEscDays = config.rivalryMinEscalationDays || 2;
    const heroines = this.host.catalog.heroineIds.length ? this.host.catalog.heroineIds : ['mira', 'yuki', 'rin'];
    const actionsData = this.host.catalog.rivalActions;

    for (const heroine of heroines) {
      if (this.state.flag('lost_' + heroine)) {
        this.get(heroine).phase = 'won';
        continue;
      }
      const rival = this.get(heroine);
      if (
        rival.confrontationOutcome === 'player_won' ||
        this.state.flag('confrontation_won_' + heroine) ||
        (Number(this.state.flag('pullcut_' + heroine)) > 0 && !this.state.flag('rival_' + heroine))
      ) {
        if (rival.phase !== 'withdrawn') this.setPhase(heroine, 'withdrawn', 'confrontation_won', day);
        continue;
      }
      rival.daysInPhase = (rival.daysInPhase || 0) + 1;
      if (rival.phase === 'dormant' && this.isEligible(heroine)) {
        this.setPhase(heroine, 'observing', 'eligible_attachment');
        rival.interest = 15;
        rival.influence = 5;
        if (heroine === 'mira') this.addIntel('mira', 'mira_training');
        if (heroine === 'yuki') this.addIntel('yuki', 'yuki_literature');
      }
    }

    const candidates: Candidate[] = [];
    for (const heroine of heroines) {
      const rival = this.get(heroine);
      if (rival.phase === 'dormant' || rival.phase === 'withdrawn' || rival.phase === 'won') continue;
      if (rival.cooldownUntilDay && day < rival.cooldownUntilDay) continue;
      for (const actionId of Object.keys(actionsData)) {
        const actionDef = actionsData[actionId];
        if (!actionDef) continue;
        const utility = this.evaluateActionUtility(heroine, actionId, actionDef, day);
        if (utility > 0) candidates.push({ heroine, actionId, actionDef, utility });
      }
    }
    candidates.sort((a, b) => b.utility - a.utility);

    let budget = 1;
    for (const candidate of candidates) {
      if (budget <= 0) break;
      budget--;
      const { heroine, actionId, actionDef } = candidate;
      const rival = this.get(heroine);
      rival.interest = Math.min(100, rival.interest + (actionDef.interestGain || 5));
      rival.influence = Math.min(100, rival.influence + (actionDef.influenceGain || 5));
      rival.lastActionDay = day;
      rival.lastAction = actionId;
      if (!rival.lastActionDays) rival.lastActionDays = {};
      rival.lastActionDays[actionId] = day;
      if (actionDef.securityDamage) {
        this.host.relationship.apply(heroine, { security: actionDef.securityDamage }, 'kaito_reliable_presence');
      }
      if (actionDef.trustDamage) {
        this.host.relationship.apply(heroine, { trust: actionDef.trustDamage }, 'kaito_suggest_doubt');
      }
      if (actionDef.journalEntry?.[heroine]) {
        this.host.addJournal({
          key: `kaito_act_${heroine}_${day}`,
          day,
          type: 'rival_action',
          title: '[Động thái] Kaito',
          text: actionDef.journalEntry[heroine]!,
        });
      }
      if (actionId === 'withdraw') this.setPhase(heroine, 'withdrawn', 'voluntary_withdrawal');
      this.host.emit('kaito_action', {
        heroine,
        actionId,
        day,
        utility: candidate.utility,
        influence: rival.influence,
        phase: rival.phase,
      });
    }

    for (const heroine of heroines) {
      const rival = this.get(heroine);
      if (rival.phase === 'dormant' || rival.phase === 'withdrawn' || rival.phase === 'won') {
        this.syncFlags(heroine, rival.phase);
        continue;
      }
      if (rival.confrontationOutcome === 'player_won') {
        this.syncFlags(heroine, 'withdrawn');
        continue;
      }
      if (rival.cooldownUntilDay && day < rival.cooldownUntilDay) continue;
      const contact = this.state.meaningfulContact[heroine] ?? { lastDay: 0 };
      const neglectDays = contact.lastDay ? Math.max(0, day - contact.lastDay) : day;

      if (rival.phase === 'observing') {
        if (rival.influence >= 25 && rival.daysInPhase >= minEscDays) {
          this.setPhase(heroine, 'courting', 'observing_escalation');
        }
      } else if (rival.phase === 'courting') {
        const warningInterval = config.rivalryWarningIntervalDays !== undefined ? config.rivalryWarningIntervalDays : minEscDays;
        if (rival.influence >= 50 && rival.daysInPhase >= warningInterval) {
          rival.warningCount = (rival.warningCount || 0) + 1;
          rival.warningDay = day;
          rival.lastActionDay = day;
          const name = this.host.catalog.characters[heroine]?.name || heroine;
          this.host.addJournal({
            key: `kaito_warn_${heroine}_d${day}`,
            day,
            type: 'warning',
            title: `[Cảnh báo] Kaito tiếp cận ${name}`,
            text: `Kaito dạo này thường xuyên xuất hiện thân thiết quanh ${name}. Hãy chú ý dành thời gian bên cô ấy.`,
          });
          this.setPhase(heroine, 'threatening', 'warning_issued');
        }
      } else if (rival.phase === 'threatening') {
        const counterplayWindow =
          config.rivalryCounterplayWindowDays !== undefined ? config.rivalryCounterplayWindowDays : minEscDays;
        const daysSinceWarning = rival.warningDay ? Math.max(0, day - rival.warningDay) : rival.daysInPhase;
        if (
          rival.influence >= 75 &&
          neglectDays >= 3 &&
          rival.daysInPhase >= counterplayWindow &&
          daysSinceWarning >= counterplayWindow
        ) {
          this.setPhase(heroine, 'fractured', 'neglect_timeout');
          this.host.setFlag('warned_rival_' + heroine, true);
        }
      } else if (rival.phase === 'fractured') {
        this.host.setFlag('rival_' + heroine, true);
      }
      this.syncFlags(heroine, rival.phase);
    }
  }

  getCounterplayInterval(heroine: string): {
    warningDay: number | null | undefined;
    windowDays: number;
    daysSinceWarning: number;
    daysRemaining: number;
    inCounterplayWindow: boolean;
    canFracture: boolean;
  } {
    const rival = this.get(heroine);
    const config = this.host.catalog.config;
    const windowDays = config.rivalryCounterplayWindowDays !== undefined ? config.rivalryCounterplayWindowDays : 2;
    const daysSinceWarning = rival.warningDay ? Math.max(0, (this.state.day || 1) - rival.warningDay) : rival.daysInPhase;
    const daysRemaining = Math.max(0, windowDays - daysSinceWarning);
    return {
      warningDay: rival.warningDay,
      windowDays,
      daysSinceWarning,
      daysRemaining,
      inCounterplayWindow: rival.phase === 'threatening' && daysRemaining > 0,
      canFracture: daysRemaining === 0,
    };
  }
}
