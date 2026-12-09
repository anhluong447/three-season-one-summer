/** Cross-feature value types used by the headless rules. */

import type { SlotName } from '../session/state';

export interface PendingState {
  slots: number;
  goto: { map: string; spawn: string } | null;
  ending: string | null;
}

export interface EffectContext {
  kind?: string | undefined;
  repeat?: boolean | undefined;
  heroine?: string | null | undefined;
  dialogue?: string | undefined;
  cause?: string | undefined;
  promiseId?: string | undefined;
}

export interface JournalInput {
  key?: string | null | undefined;
  title?: string | undefined;
  text?: string | undefined;
  type?: string | null | undefined;
  day?: number | undefined;
  slot?: number | undefined;
}

export interface DialogueChoiceView {
  index: number;
  text: string;
  enabled: boolean;
  hint: string | null;
}

export interface PortraitView {
  id: string;
  expr: string;
  dim: boolean;
}

export interface DialogueLineView {
  type: 'line';
  speaker: string;
  name: string;
  portrait: PortraitView | null;
  bg: string | null;
  italic: boolean;
  text: string;
}

export interface DialogueChoiceViewState {
  type: 'choice';
  speaker: string;
  name: string;
  portrait: PortraitView | null;
  bg: string | null;
  italic: boolean;
  prompt: string | null;
  choices: DialogueChoiceView[];
}

export interface DialogueMinigameView {
  type: 'minigame';
  game: string;
  params: Readonly<Record<string, unknown>>;
  nodeId: string | null;
}

export type DialogueView = DialogueLineView | DialogueChoiceViewState | DialogueMinigameView;

export interface DialogueSessionInfo {
  id: string;
  opts: Record<string, unknown>;
  heroine: string | null;
}

export interface DialogueOptions {
  heroine?: string | null | undefined;
  kind?: string | undefined;
  slotCost?: number | undefined;
  eventId?: string | undefined;
  repeat?: boolean | undefined;
  bg?: string | undefined;
}

export type SettlementStep =
  | { type: 'slot'; day: number; slot: number; weather: string; newDay: boolean }
  | { type: 'autosave' }
  | { type: 'forced'; event: unknown; teleport: unknown }
  | { type: 'teleport'; map: string; x: number; y: number }
  | { type: 'ending'; id: string | null };

export interface GameCue {
  readonly type: string;
  readonly [key: string]: unknown;
}

export interface TraceEntry {
  action: string;
  accepted: boolean;
  reason?: string;
  preHash: number;
  postHash: number;
  events: string[];
  settlement: SettlementStep[];
  rngState: number;
  saveAttempt?: { slot: string | number; ok: boolean };
}

export interface CommandAccepted {
  accepted: true;
  [key: string]: unknown;
}

export interface CommandRejected {
  accepted: false;
  reason: string;
  [key: string]: unknown;
}

export type CommandOutcome = CommandAccepted | CommandRejected;

export function slotNameAt(slot: number): SlotName {
  return slot === 0 ? 'morning' : slot === 1 ? 'afternoon' : slot === 2 ? 'evening' : 'night';
}
