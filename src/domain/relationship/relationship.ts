/** Trust, security, resentment, status and scars (`js/core/RelationshipManager.js`). */

import type { SocialHost } from '../game/host';
import type { RelationshipStateData, ScarState } from '../session/state';
import { clamp } from '../shared/util';

export const RELATIONSHIP_STATUSES = [
  'unmet',
  'acquaintance',
  'close',
  'dating',
  'strained',
  'broken',
  'reconciling',
  'reconciled',
  'tentative',
  'closure',
  'lost',
] as const;

export type RelationshipStatus = (typeof RELATIONSHIP_STATUSES)[number];

export interface RelationshipDeltas {
  trust?: number;
  security?: number;
  resentment?: number;
  [metric: string]: number | undefined;
}

export interface ContactContext {
  kind?: string;
  day?: number;
  slot?: number;
}

export class RelationshipService {
  constructor(private readonly host: SocialHost) {}

  private get state() {
    return this.host.state;
  }

  defaultState(): RelationshipStateData {
    return {
      trust: 50,
      security: 50,
      resentment: 0,
      commitment: 'none',
      status: 'unmet',
      scars: [],
      lastMeaningfulContactDay: null,
      neglectDays: 0,
      lastRepairedDay: null,
    };
  }

  get(heroine: string): RelationshipStateData {
    let relationship = this.state.relationship[heroine];
    if (!relationship) {
      relationship = this.defaultState();
      this.state.relationship[heroine] = relationship;
    }
    return relationship;
  }

  apply(heroine: string, deltas: RelationshipDeltas, cause?: string, context?: unknown): RelationshipStateData | undefined {
    if (!heroine || !deltas) return undefined;
    const relationship = this.get(heroine);
    const before = { trust: relationship.trust, security: relationship.security, resentment: relationship.resentment };

    if (deltas.trust !== undefined) {
      let delta = Number(deltas.trust) || 0;
      if (delta > 0 && relationship.resentment > 50) delta = Math.ceil(delta * 0.6);
      relationship.trust = clamp(Math.round(relationship.trust + delta), 0, 100);
    }
    if (deltas.security !== undefined) {
      const delta = Number(deltas.security) || 0;
      relationship.security = clamp(Math.round(relationship.security + delta), 0, 100);
    }
    if (deltas.resentment !== undefined) {
      const delta = Number(deltas.resentment) || 0;
      relationship.resentment = clamp(Math.round(relationship.resentment + delta), 0, 100);
    }

    const changed =
      relationship.trust !== before.trust ||
      relationship.security !== before.security ||
      relationship.resentment !== before.resentment;
    if (changed) {
      this.host.emit('relationship_change', {
        heroine,
        before,
        after: {
          trust: relationship.trust,
          security: relationship.security,
          resentment: relationship.resentment,
        },
        cause: cause || 'direct',
        context: context || {},
      });
    }
    return relationship;
  }

  recordContact(heroine: string, context?: ContactContext): void {
    if (!heroine) return;
    const relationship = this.get(heroine);
    const day = context?.day || this.state.day;
    relationship.lastMeaningfulContactDay = day;
    relationship.neglectDays = 0;
    if (relationship.status === 'unmet') this.transition(heroine, 'acquaintance', 'first_contact');
  }

  transition(heroine: string, newStatus: string, cause?: string): void {
    if (RELATIONSHIP_STATUSES.indexOf(newStatus as RelationshipStatus) < 0) {
      this.host.warn(`RelationshipManager: unknown status '${newStatus}'`);
      return;
    }
    const relationship = this.get(heroine);
    const oldStatus = relationship.status;
    if (oldStatus === newStatus) return;
    if (oldStatus === 'lost' && (newStatus === 'dating' || newStatus === 'close')) {
      this.host.warn(
        `RelationshipManager: cannot transition from 'lost' to '${newStatus}' without reconciliation`,
      );
      return;
    }
    relationship.status = newStatus;
    this.syncCompatibilityFlags(heroine, newStatus);
    this.host.emit('relationship_status_change', {
      heroine,
      oldStatus,
      newStatus,
      cause: cause || 'scripted',
      day: this.state.day,
    });
  }

  private syncCompatibilityFlags(heroine: string, status: string): void {
    if (status === 'lost') {
      this.host.setFlag('lost_' + heroine, true);
      this.host.clearFlag('romance_' + heroine);
      // Legacy reads `GameState.relationships`, which is never populated, so
      // `committed` is always cleared here. Preserved for parity.
      this.host.clearFlag('committed');
    } else if (status === 'dating') {
      this.host.setFlag('romance_' + heroine, true);
      this.host.setFlag('committed', true);
    } else if (status === 'broken') {
      this.host.clearFlag('romance_' + heroine);
      this.host.clearFlag('committed');
    } else if (status === 'acquaintance' || status === 'close') {
      this.host.setFlag('met_' + heroine, true);
    }
  }

  scar(heroine: string, scarId: string, severity?: number): void {
    if (!heroine || !scarId) return;
    const relationship = this.get(heroine);
    if (!relationship.scars) relationship.scars = [];
    const def = this.host.catalog.memories.scars[scarId] ?? {};
    const steps = def.repairSteps ? [...def.repairSteps] : ['acknowledgment', 'sincere_apology', 'consistent_presence'];

    let scar = relationship.scars.find((entry) => entry.id === scarId);
    if (scar) {
      scar.severity = Math.max(scar.severity, severity || 1);
    } else {
      scar = {
        id: scarId,
        name: def.name || scarId,
        severity: severity || def.severity || 1,
        originDay: this.state.day,
        acknowledged: false,
        repairStepIndex: 0,
        steps,
        repaired: false,
        residualImpact: Math.max(1, (severity || def.severity || 1) - 1),
      };
      relationship.scars.push(scar);
      this.apply(heroine, { trust: -10, resentment: 15 }, 'scar_formed', { scarId });
      if (
        relationship.status === 'acquaintance' ||
        relationship.status === 'close' ||
        relationship.status === 'dating'
      ) {
        this.transition(heroine, 'strained', 'scar_formed');
      }
    }

    const memoryScars = this.host.memory.get().scars;
    if (!memoryScars[heroine]) memoryScars[heroine] = {};
    const existing = memoryScars[heroine]![scarId];
    if (!existing) {
      memoryScars[heroine]![scarId] = scar;
    } else {
      scar.repairStepIndex = existing.repairStepIndex;
      scar.repaired = existing.repaired;
      scar.steps = existing.steps;
    }
  }

  hasScar(heroine: string, scarId?: string): boolean {
    const relationship = this.get(heroine);
    if (!relationship.scars || !relationship.scars.length) return false;
    if (!scarId) return relationship.scars.some((scar) => !scar.repaired);
    const alias = this.host.memory.SCAR_ALIASES[scarId];
    return relationship.scars.some(
      (scar) => (scar.id === scarId || (alias !== undefined && scar.id === alias)) && !scar.repaired,
    );
  }

  summary(heroine: string): string {
    const relationship = this.get(heroine);
    const profile = this.host.catalog.relationshipProfiles[heroine] ?? {};
    const descriptions = profile.descriptions ?? {};
    if (relationship.status === 'unmet') return 'Chưa từng gặp mặt.';
    if (relationship.status === 'lost') return 'Mối quan hệ đã tan vỡ hoàn toàn.';
    if (relationship.resentment >= 60) return descriptions.resentful || 'Cô ấy đang cảm thấy tổn thương và phẫn nộ.';
    if (relationship.trust <= 30) return descriptions.guarded || 'Cô ấy tỏ ra vô cùng dè dặt và thận trọng.';
    if (relationship.security <= 30) return descriptions.insecure || 'Cô ấy cảm thấy bất an và không chắc về tương lai.';
    if (relationship.trust >= 80 && relationship.security >= 75) {
      return descriptions.deepTrust || 'Cô ấy hoàn toàn mở lòng và tin tưởng bạn tuyệt đối.';
    }
    return descriptions.warm || 'Mối quan hệ đang tiến triển ấm áp và chân thành.';
  }

  dailyTick(day: number): void {
    const heroines = this.host.catalog.heroineIds.length ? this.host.catalog.heroineIds : ['mira', 'yuki', 'rin'];
    for (const heroine of heroines) {
      const relationship = this.get(heroine);
      if (relationship.status === 'unmet' || relationship.status === 'lost') continue;
      relationship.neglectDays =
        relationship.lastMeaningfulContactDay !== null
          ? Math.max(0, day - relationship.lastMeaningfulContactDay)
          : day;
      if (relationship.neglectDays >= 2) this.apply(heroine, { security: -3 }, 'daily_neglect');
      if (relationship.neglectDays >= 4) {
        this.apply(heroine, { resentment: 4, security: -4 }, 'prolonged_neglect');
      }
      if (relationship.neglectDays === 0 && relationship.resentment > 0) {
        this.apply(heroine, { resentment: -2 }, 'natural_healing');
      }
    }
  }
}

export function cloneScar(scar: ScarState): ScarState {
  return { ...scar, steps: [...scar.steps] };
}
