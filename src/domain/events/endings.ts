/** Ending selection and epilogue (`js/core/EndingManager.js`). */

import type { ContentCatalog, EndingRecord } from '../content/types';
import type { GameState } from '../session/state';

export interface EndingHost {
  readonly state: GameState;
  readonly catalog: ContentCatalog;
  checkCondition(condition: unknown): boolean;
}

export function evaluateEnding(host: EndingHost): string | null {
  for (const ending of host.catalog.endings) {
    if (host.checkCondition(ending.cond)) return ending.id;
  }
  return host.catalog.endings[host.catalog.endings.length - 1]?.id ?? null;
}

export function getEnding(catalog: ContentCatalog, id: string): EndingRecord | null {
  return catalog.endings.find((ending) => ending.id === id) ?? null;
}

export function endingParagraphs(host: EndingHost, ending: EndingRecord): string[] {
  return (ending.epilogue ?? []).map((paragraph, index) =>
    host.catalog.localization
      .get((ending._k ?? 'ending.' + ending.id) + '.epilogue.' + index, paragraph)
      .replace(/\{player\}/g, host.state.playerName),
  );
}
