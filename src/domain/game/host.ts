/** The rules' view of the session host. Implemented by `GameEngine`. */

import type { ContentCatalog } from '../content/types';
import type { GameState, FlagValue } from '../session/state';
import type { EffectContext, JournalInput, PendingState } from './types';
import type { AffectionService } from '../relationship/affection';
import type { MemoryService } from '../relationship/memory';
import type { PromiseService } from '../relationship/promise';
import type { RelationshipService } from '../relationship/relationship';
import type { RivalService } from '../relationship/rival';
import type { RumorService } from '../relationship/rumor';

export interface SocialHost {
  readonly state: GameState;
  readonly catalog: ContentCatalog;
  warn(message: string): void;
  emit(type: string, payload?: unknown): void;
  setFlag(name: string, value?: FlagValue): void;
  clearFlag(name: string): void;
  incFlag(name: string, amount?: number): void;
  addJournal(entry: JournalInput): void;
  runEffects(list: readonly string[] | string | undefined, ctx?: EffectContext): void;
  recordMeaningfulContact(heroine: string, kind: string, day?: number, slot?: number): void;
  readonly affection: AffectionService;
  readonly relationship: RelationshipService;
  readonly memory: MemoryService;
  readonly promise: PromiseService;
  readonly rumor: RumorService;
  readonly rival: RivalService;
}

export interface GameHost extends SocialHost {
  readonly pending: PendingState;
  resolve(path: string): unknown;
  cue(cue: import('./types').GameCue): void;
  addMoney(amount: number): void;
  addStat(name: string, amount: number): void;
  addItem(id: string, amount?: number): void;
  removeItem(id: string, amount?: number): boolean;
}
