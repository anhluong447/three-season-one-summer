/** Memories, scar lifecycle and multi-step repair (`js/core/MemoryManager.js`). */

import type { SocialHost } from '../game/host';
import type { MemoryLedgerData, ScarState } from '../session/state';

export const SCAR_ALIASES: Readonly<Record<string, string>> = {
  clinic_abandonment: 'broken_promise',
  manuscript_neglect: 'breach_of_privacy',
  arcade_broken_trust: 'public_humiliation',
  broken_promise: 'clinic_abandonment',
  breach_of_privacy: 'manuscript_neglect',
  public_humiliation: 'arcade_broken_trust',
};

export interface RepairOutcome {
  success: boolean;
  reason?: string;
  expected?: string;
  repaired?: boolean;
  currentStepIndex?: number;
  nextStep?: string | null;
}

export class MemoryService {
  readonly SCAR_ALIASES = SCAR_ALIASES;

  constructor(private readonly host: SocialHost) {}

  private get state() {
    return this.host.state;
  }

  get(): MemoryLedgerData {
    if (!this.state.memories) {
      this.state.memories = { recorded: [], scars: { mira: {}, yuki: {}, rin: {} } };
    }
    const ledger = this.state.memories;
    if (!ledger.recorded) ledger.recorded = [];
    if (!ledger.scars) ledger.scars = { mira: {}, yuki: {}, rin: {} };
    return ledger;
  }

  record(id: string, details?: { heroine?: string; day?: number; slot?: number; witnessed?: boolean; participants?: string[] }): void {
    const state = this.get();
    if (state.recorded.some((memory) => memory.id === id)) return;
    const def = this.host.catalog.memories.memories[id] ?? {};
    const entry = {
      id,
      name: def.name || id,
      desc: def.desc || '',
      heroine: details?.heroine || def.heroine || null,
      day: details?.day || this.state.day,
      slot: details?.slot || this.state.slot,
      witnessed: details?.witnessed !== undefined ? details.witnessed : true,
      participants: details?.participants || [],
    };
    state.recorded.push(entry);
    this.host.emit('memory_recorded', entry);
  }

  has(id: string): boolean {
    return this.get().recorded.some((memory) => memory.id === id);
  }

  addScar(heroine: string, scarId: string, originDay?: number): ScarState {
    const state = this.get();
    if (!state.scars[heroine]) state.scars[heroine] = {};
    const def = this.host.catalog.memories.scars[scarId] ?? {
      severity: 2,
      repairSteps: ['acknowledgment', 'sincere_apology', 'consistent_presence'],
    };
    const scar: ScarState = {
      id: scarId,
      name: def.name || scarId,
      severity: def.severity || 2,
      originDay: originDay || this.state.day,
      acknowledged: false,
      repairStepIndex: 0,
      steps: def.repairSteps ? [...def.repairSteps] : [],
      repaired: false,
      residualImpact: Math.max(1, (def.severity || 2) - 1),
    };
    state.scars[heroine]![scarId] = scar;
    this.host.relationship.scar(heroine, scarId, def.severity || 2);
    this.host.emit('scar_added', { heroine, scarId });
    return scar;
  }

  getScar(heroine: string, scarId: string): ScarState | null {
    const state = this.get();
    const alias = SCAR_ALIASES[scarId];
    const bucket = state.scars[heroine];
    let scar = (bucket && (bucket[scarId] || (alias ? bucket[alias] : undefined))) || null;
    if (!scar) {
      const relationship = this.host.relationship.get(heroine);
      scar =
        relationship.scars?.find(
          (entry) => entry.id === scarId || (alias !== undefined && entry.id === alias),
        ) ?? null;
      if (scar) {
        if (!scar.steps) {
          const defs = this.host.catalog.memories.scars;
          const def = defs[scar.id] ?? defs[scarId] ?? (alias ? defs[alias] : undefined) ?? {};
          scar.steps = def.repairSteps
            ? [...def.repairSteps]
            : ['acknowledgment', 'sincere_apology', 'consistent_presence'];
        }
        if (scar.repairStepIndex === undefined) scar.repairStepIndex = 0;
        if (!state.scars[heroine]) state.scars[heroine] = {};
        state.scars[heroine]![scar.id] = scar;
        if (scar.id !== scarId) state.scars[heroine]![scarId] = scar;
      }
    }
    return scar;
  }

  advanceRepair(heroine: string, scarId: string, step?: string): RepairOutcome {
    const scar = this.getScar(heroine, scarId);
    if (!scar) return { success: false, reason: 'no_such_scar' };
    if (scar.repaired) return { success: false, reason: 'already_repaired' };

    const expected = scar.steps[scar.repairStepIndex];
    if (step && expected && step !== expected) {
      return { success: false, reason: 'wrong_step_order', expected };
    }
    if (scar.repairStepIndex === 0) scar.acknowledged = true;
    scar.repairStepIndex++;

    const complete = scar.repairStepIndex >= scar.steps.length;
    if (!complete) {
      const relationship = this.host.relationship.get(heroine);
      if (relationship.status === 'strained' || relationship.status === 'broken') {
        this.host.relationship.transition(heroine, 'reconciling', 'reconciliation_started');
      }
    } else {
      scar.repaired = true;
      const alias = SCAR_ALIASES[scarId];
      const state = this.get();
      if (alias && state.scars[heroine]?.[alias]) {
        state.scars[heroine]![alias]!.repaired = true;
        state.scars[heroine]![alias]!.repairStepIndex = scar.repairStepIndex;
      }
      const relationship = this.host.relationship.get(heroine);
      if (relationship.scars) {
        for (const entry of relationship.scars) {
          if (entry.id === scarId || (alias && entry.id === alias) || entry.id === scar.id) {
            entry.repaired = true;
          }
        }
      }
      this.host.relationship.apply(heroine, { trust: 25, security: 25, resentment: -25 }, 'reconciliation');
      if (
        relationship.status === 'strained' ||
        relationship.status === 'broken' ||
        relationship.status === 'reconciling'
      ) {
        this.host.relationship.transition(heroine, 'reconciled', 'scar_repaired');
      }
      const rival = this.host.rival.get(heroine);
      if (rival.phase === 'fractured' || rival.phase === 'threatening') {
        this.host.rival.setPhase(heroine, 'courting', 'scar_repaired');
      }
      const character = this.host.catalog.characters[heroine];
      this.host.addJournal({
        key: `scar_rep_${heroine}_${scarId}`,
        day: this.state.day,
        type: 'reconciliation',
        title: '[Hàn gắn] Mối quan hệ được xoa dịu',
        text: `Bạn và ${character?.name || heroine} đã cùng nhau vượt qua được vết thương "${scar.name || scarId}".`,
      });
      this.host.emit('scar_repaired', { heroine, scarId });
    }

    return {
      success: true,
      repaired: scar.repaired,
      currentStepIndex: scar.repairStepIndex,
      nextStep: scar.steps[scar.repairStepIndex] || null,
    };
  }
}
