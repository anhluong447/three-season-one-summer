/*
 * shellViewState.ts — typed shell model and the pure mapping to what the view shows.
 *
 * This state is shell chrome only: runtime lifecycle, a read-only summary of the
 * embedded legacy game and notices. Gameplay state, frames and DOM nodes never
 * belong here; the legacy artifact inside the iframe remains the only writer.
 */

export type ShellPhase = 'booting' | 'ready' | 'error' | 'disposed';

export type GamePhase = 'title' | 'exploration' | 'dialogue' | 'minigame' | 'ending' | 'unknown';

/** Read-only mirror of the legacy runtime, refreshed on its own events. */
export interface RuntimeStatus {
  readonly gamePhase: GamePhase;
  readonly day: number | null;
  readonly slot: string | null;
  readonly place: string | null;
}

export interface ShellModel {
  readonly phase: ShellPhase;
  readonly status: RuntimeStatus | null;
  readonly error: string | null;
}

export type ShellTone = 'booting' | 'ready' | 'error' | 'dim';

export type ShellOverlay = 'none' | 'loading' | 'error';

export interface ShellViewState {
  readonly phase: ShellPhase;
  readonly statusLine: string;
  readonly detail: string;
  readonly tone: ShellTone;
  readonly overlay: ShellOverlay;
  readonly error: string | null;
  readonly canReload: boolean;
  readonly canFocusGame: boolean;
}

export const INITIAL_SHELL_MODEL: ShellModel = Object.freeze({
  phase: 'booting',
  status: null,
  error: null,
});

function phaseLabel(status: RuntimeStatus): string {
  switch (status.gamePhase) {
    case 'title':
      return 'Title screen';
    case 'exploration':
      return 'Exploring';
    case 'dialogue':
      return 'In dialogue';
    case 'minigame':
      return 'Minigame';
    case 'ending':
      return 'Ending';
    default:
      return 'Runtime ready';
  }
}

function timeLabel(status: RuntimeStatus): string {
  const parts: string[] = [];
  if (status.day !== null) parts.push(`Day ${status.day}`);
  if (status.slot) parts.push(status.slot);
  if (status.place) parts.push(status.place);
  return parts.join(' · ');
}

export function toViewState(model: ShellModel): ShellViewState {
  const base = {
    phase: model.phase,
    detail: '',
    canReload: model.phase === 'ready' || model.phase === 'error',
    canFocusGame: model.phase === 'ready',
    error: model.error,
  } as const;

  if (model.phase === 'error') {
    const detail = model.error ?? 'The embedded legacy runtime did not start.';
    return {
      ...base,
      statusLine: 'Legacy runtime unavailable',
      detail,
      tone: 'error',
      overlay: 'error',
    };
  }

  if (model.phase === 'booting') {
    return {
      ...base,
      statusLine: model.status ? 'Restarting legacy runtime…' : 'Loading legacy runtime…',
      detail: 'Starting the embedded original build.',
      tone: 'booting',
      overlay: 'loading',
    };
  }

  if (model.phase === 'disposed') {
    return {
      ...base,
      statusLine: 'Shell closed',
      detail: 'The compatibility shell has been disposed.',
      tone: 'dim',
      overlay: 'none',
      canReload: false,
      canFocusGame: false,
    };
  }

  if (!model.status) {
    return {
      ...base,
      statusLine: 'Legacy runtime ready',
      detail: 'The embedded original build is running.',
      tone: 'ready',
      overlay: 'none',
    };
  }

  const title = phaseLabel(model.status);
  const time = timeLabel(model.status);
  return {
    ...base,
    statusLine: time ? `${title} · ${time}` : title,
    detail: 'Play inside the frame; the shell only observes the legacy runtime.',
    tone: 'ready',
    overlay: 'none',
  };
}
