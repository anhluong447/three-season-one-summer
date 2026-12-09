/** Grounded rumor propagation (`js/core/RumorManager.js`). */

import type { ContentCatalog, RumorTemplate } from '../content/types';
import type { SocialHost } from '../game/host';
import type { RumorLedgerData, RumorRecordData } from '../session/state';

function rumorTemplate(catalog: ContentCatalog, id: string): RumorTemplate {
  return catalog.rumorTemplates[id] ?? { id };
}

export class RumorService {
  constructor(private readonly host: SocialHost) {}

  private get state() {
    return this.host.state;
  }

  defaultState(): RumorLedgerData {
    return { active: [], knownByPlayer: [], history: [] };
  }

  get(): RumorLedgerData {
    if (!this.state.rumors) this.state.rumors = this.defaultState();
    const state = this.state.rumors;
    if (!state.active) state.active = [];
    if (!state.knownByPlayer) state.knownByPlayer = [];
    if (!state.history) state.history = [];
    return state;
  }

  spawn(templateId: string, day?: number): RumorRecordData | null {
    const actualDay = day || this.state.day || 1;
    const template = this.host.catalog.rumorTemplates[templateId];
    if (!template) {
      this.host.warn(`RumorManager: unknown template ${templateId}`);
      return null;
    }
    const state = this.get();
    if (state.active.some((rumor) => rumor.templateId === templateId && !rumor.resolved)) return null;
    const rumor: RumorRecordData = {
      id: templateId + '_d' + actualDay,
      templateId,
      origin: template.origin,
      subjects: [...(template.subjects ?? [])],
      claim: template.claim,
      truth: template.truth || 'partial',
      sourceNpc: template.sourceNpc,
      strength: template.initialStrength || 50,
      createdDay: actualDay,
      expiresDay: actualDay + (template.lifetime || 6),
      heardBy: template.sourceNpc ? [template.sourceNpc] : [],
      believedBy: template.sourceNpc ? [template.sourceNpc] : [],
      resolved: false,
      debunked: false,
    };
    state.active.push(rumor);
    state.history.push({ day: actualDay, type: 'spawn', id: rumor.id });
    this.host.emit('rumor_spawned', rumor);
    return rumor;
  }

  learnByPlayer(rumorId: string): void {
    const state = this.get();
    const rumor = state.active.find((entry) => entry.id === rumorId || entry.templateId === rumorId);
    const instanceId = rumor ? rumor.id : rumorId;
    const templateId = rumor ? rumor.templateId : rumorId;
    if (state.knownByPlayer.indexOf(instanceId) < 0) state.knownByPlayer.push(instanceId);
    if (state.knownByPlayer.indexOf(templateId) < 0) state.knownByPlayer.push(templateId);
    const template = rumorTemplate(this.host.catalog, templateId);
    this.host.addJournal({
      key: `rumor_learn_${templateId}`,
      day: this.state.day,
      type: 'rumor',
      title: '[Tin đồn] Lời xì xào trong thị trấn',
      text: template.text || rumor?.text || template.claim || templateId,
    });
    this.host.emit('rumor_learned_by_player', { rumorId: instanceId, templateId });
  }

  debunk(rumorId: string, evidenceItem?: string): { success: boolean; reason?: string } {
    const state = this.get();
    const rumor = state.active.find(
      (entry) => (entry.id === rumorId || entry.templateId === rumorId) && !entry.resolved,
    );
    if (!rumor) return { success: false, reason: 'not_found' };
    const template = rumorTemplate(this.host.catalog, rumor.templateId);
    if (rumor.truth === 'true') return { success: false, reason: 'cannot_debunk_truth' };
    if (template.debunkableWith && template.debunkableWith !== evidenceItem) {
      return { success: false, reason: 'invalid_evidence' };
    }
    rumor.resolved = true;
    rumor.debunked = true;
    rumor.strength = 0;
    for (const subject of rumor.subjects) {
      if (this.host.catalog.characters[subject]) {
        this.host.relationship.apply(subject, { trust: 15, security: 15, resentment: -10 }, 'rumor_debunked');
      }
    }
    this.host.addJournal({
      key: `rumor_debunk_${rumor.templateId}`,
      day: this.state.day,
      type: 'rumor_resolved',
      title: '[Đính chính] Tin đồn thất thiệt đã được làm sáng tỏ',
      text: `Tin đồn thất thiệt "${template.claim || rumor.templateId}" đã được làm sáng tỏ bằng chứng cứ xác thực.`,
    });
    this.host.emit('rumor_debunked', {
      rumorId: rumor.id,
      templateId: rumor.templateId,
      evidenceItem,
    });
    return { success: true };
  }

  dailyTick(day: number): void {
    const state = this.get();
    const network = this.host.catalog.villagerNetwork.edges;
    const templates = this.host.catalog.rumorTemplates;

    for (const rumor of state.active) {
      if (!rumor.resolved && day > rumor.expiresDay) {
        rumor.resolved = true;
        this.host.emit('rumor_expired', { id: rumor.id });
      }
    }

    for (const rumor of state.active) {
      if (rumor.resolved) continue;
      const template = templates[rumor.templateId] ?? { id: rumor.templateId };
      const currentlyHeard = [...rumor.heardBy];
      for (const speaker of currentlyHeard) {
        for (const edge of network) {
          let neighbor: string | null = null;
          if (edge.from === speaker && rumor.heardBy.indexOf(edge.to) < 0) neighbor = edge.to;
          else if (edge.to === speaker && rumor.heardBy.indexOf(edge.from) < 0) neighbor = edge.from;
          if (!neighbor) continue;
          const probability = (edge.weight || 0.5) * (rumor.strength / 100);
          if (this.state.rng.next() < probability) {
            rumor.heardBy.push(neighbor);
            const beliefProbability = rumor.truth === 'false' ? 0.45 : rumor.truth === 'true' ? 0.85 : 0.65;
            if (this.state.rng.next() < beliefProbability) {
              rumor.believedBy.push(neighbor);
              if (neighbor === 'kaito' && template.kaitoIntelUnlock) {
                this.host.rival.addIntel(
                  template.kaitoIntelUnlock.heroine,
                  template.kaitoIntelUnlock.fact,
                );
              }
              const beliefDeltas = template.effectsOnBelief?.[neighbor];
              if (beliefDeltas) {
                this.host.relationship.apply(neighbor, beliefDeltas, 'rumor_belief');
              }
            }
          }
        }
      }
      rumor.strength = Math.max(0, rumor.strength - 6);
    }
  }
}
