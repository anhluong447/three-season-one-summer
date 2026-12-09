/*
 * LegacyRuntimeBridge.ts — the compatibility bridge in front of the embedded
 * legacy artifact.
 *
 * R01 mode is deliberately legacy-owned: the artifact's own UI is the single
 * writer for gameplay. This bridge therefore:
 *   - boots the same-origin iframe and waits for the real legacy boot to finish;
 *   - reads immutable runtime snapshots and a status mirror through narrow,
 *     audited accessors (never by copying game rules);
 *   - forwards non-mutating legacy notices to `LegacyRuntime.subscribe`;
 *   - refuses direct GameCommand dispatch instead of pretending to accept it.
 *
 * Refusing dispatch is the honest R01 state: driving Flow/DM from outside while
 * the legacy UI also drives them would create a second input writer and a
 * half-migrated settlement path. `docs/LEGACY_BRIDGE.md` records the coverage
 * matrix and the R02 work needed to enable command delegation.
 */

import type { GameCommand, GameEvent, Weather } from '../../domain/session/contracts';
import type {
  LegacyRuntime,
  RuntimeCommandOutcome,
  RuntimeSnapshot,
} from '../../application/ports/runtime';
import type { ShellRuntimeControl } from '../game/shellController';
import type { RuntimeStatus } from '../game/shellViewState';
import {
  isLegacyReady,
  readBootFailure,
  readDialogueId,
  readGameState,
  readLegacySurface,
  readLegacyView,
  readRuntimeSnapshot,
  type LegacyTS,
} from './legacySurface';

/**
 * Consumer-owned port for the injected frame host. Declaring it here keeps the
 * dependency direction right: the bridge does not import the infrastructure
 * adapter, and `createIframeHost` satisfies this shape structurally. The host
 * owns DOM lifecycle only.
 */
export interface LegacyFrameHost {
  window(): Window | null;
  waitFor<T>(
    probe: (win: Window) => T | null | undefined,
    options?: { readonly timeoutMs?: number; readonly pollMs?: number },
  ): Promise<T>;
  reload(): void;
  focus(): void;
  dispose(): void;
}

export interface LegacyRuntimeBridgeOptions {
  readonly host: LegacyFrameHost;
  /** Shell document, used only for visibility-driven mirror refreshes. */
  readonly document: Document;
  readonly statusPollMs?: number;
  readonly focusOnReady?: boolean;
  readonly readyTimeoutMs?: number;
  readonly onDiagnostic?: (message: string, error?: unknown) => void;
}

export interface LegacyRuntimeBridge extends LegacyRuntime, ShellRuntimeControl {
  /** True once the artifact booted and the mirror is live. */
  isReady(): boolean;
}

const UNKNOWN_STATUS: RuntimeStatus = Object.freeze({
  gamePhase: 'unknown',
  day: null,
  slot: null,
  place: null,
});

const DISPATCH_REFUSAL =
  'Legacy gameplay commands are owned by the embedded UI in R01. This bridge exposes reads only; command delegation is an R02 migration step.';

function sameStatus(a: RuntimeStatus, b: RuntimeStatus): boolean {
  return (
    a.gamePhase === b.gamePhase && a.day === b.day && a.slot === b.slot && a.place === b.place
  );
}

function readWeather(value: unknown): Weather {
  return value === 'rain' || value === 'cloudy' ? value : 'sunny';
}

export function createLegacyRuntimeBridge(
  options: LegacyRuntimeBridgeOptions,
): LegacyRuntimeBridge {
  const { host, document: shellDocument } = options;
  const statusPollMs = options.statusPollMs ?? 750;
  const focusOnReady = options.focusOnReady ?? true;
  const readyTimeoutMs = options.readyTimeoutMs ?? 25_000;
  const onDiagnostic = options.onDiagnostic;

  const eventListeners = new Set<(event: GameEvent) => void>();
  const statusListeners = new Set<(status: RuntimeStatus) => void>();

  let surface: LegacyTS | null = null;
  let ready = false;
  let disposed = false;
  let started = false;
  let lastDialogueId: string | null = null;
  let legacyUnsubscribers: (() => void)[] = [];
  let statusPoll: ReturnType<typeof setInterval> | null = null;
  let bootPromise: Promise<void> | null = null;
  let lastStatus: RuntimeStatus = UNKNOWN_STATUS;

  const report = (message: string, error?: unknown): void => {
    try {
      onDiagnostic?.(error === undefined ? message : `${message}: ${String(error)}`, error);
    } catch {
      // Diagnostics must never break the bridge.
    }
  };

  const currentStatus = (): RuntimeStatus => {
    if (!ready || surface === null) return UNKNOWN_STATUS;
    return readLegacyView(surface, started).status;
  };

  const emitStatus = (force = false): void => {
    const next = currentStatus();
    if (!force && sameStatus(next, lastStatus)) return;
    lastStatus = next;
    for (const listener of Array.from(statusListeners)) {
      try {
        listener(next);
      } catch (error) {
        report('status listener failed', error);
      }
    }
  };

  const emitEvent = (event: GameEvent): void => {
    for (const listener of Array.from(eventListeners)) {
      try {
        listener(event);
      } catch (error) {
        report(`event listener for ${event.type} failed`, error);
      }
    }
  };

  const clearLegacySubscriptions = (): void => {
    const pending = legacyUnsubscribers;
    legacyUnsubscribers = [];
    for (const unsubscribe of pending) {
      try {
        unsubscribe();
      } catch (error) {
        report('legacy unsubscribe failed', error);
      }
    }
  };

  const stopPolling = (): void => {
    if (statusPoll === null) return;
    clearInterval(statusPoll);
    statusPoll = null;
  };

  const onReset = (): void => {
    if (surface === null) return;
    let state;
    try {
      state = readGameState(surface.GameState.serialize());
    } catch (error) {
      report('legacy reset read failed', error);
      return;
    }
    started = state !== null;
    lastDialogueId = null;
    emitStatus();
  };

  const onSlot = (payload: unknown): void => {
    if (surface === null) return;
    started = true;
    emitStatus();
    try {
      const state = readGameState(surface.GameState.serialize());
      if (state === null) return;
      const newDay = readFlag(payload, 'newDay');
      emitEvent({
        type: 'slotAdvanced',
        day: state.day,
        slot: state.slot,
        weather: readWeather(surface.GameState.weather(state.day)),
        newDay,
      });
    } catch (error) {
      report('slot notice failed', error);
    }
  };

  const onDialogueView = (): void => {
    if (surface === null) return;
    emitStatus();
    try {
      if (surface.DM.active !== true) return;
      const id = readDialogueId(surface);
      if (id === null || id === lastDialogueId) return;
      lastDialogueId = id;
      const session = isObject(surface.DM.session) ? surface.DM.session : null;
      const opts = session === null ? null : Reflect.get(session, 'opts');
      const kind = isObject(opts) && typeof Reflect.get(opts, 'kind') === 'string'
        ? String(Reflect.get(opts, 'kind'))
        : 'dialogue';
      emitEvent({ type: 'dialogueStarted', dialogueId: id, kind });
    } catch (error) {
      report('dialogue view notice failed', error);
    }
  };

  const onDialogueEnd = (): void => {
    if (surface === null) return;
    emitStatus();
    const id = lastDialogueId;
    lastDialogueId = null;
    if (id === null) return;
    emitEvent({ type: 'dialogueEnded', dialogueId: id });
  };

  const onVisibility = (): void => {
    if (shellDocument.visibilityState === 'visible') emitStatus();
  };

  const bind = (ts: LegacyTS): void => {
    surface = ts;
    ready = true;
    try {
      started = readGameState(ts.GameState.serialize()) !== null;
    } catch {
      started = false;
    }
    lastDialogueId = null;

    const register = (emitter: unknown, event: string, handler: (...args: unknown[]) => void): void => {
      if (!isObject(emitter) || typeof Reflect.get(emitter, 'on') !== 'function') return;
      try {
        const unsubscribe = (Reflect.get(emitter, 'on') as (name: string, fn: (...args: unknown[]) => void) => unknown).call(
          emitter,
          event,
          handler,
        );
        if (typeof unsubscribe === 'function') legacyUnsubscribers.push(unsubscribe as () => void);
      } catch (error) {
        report(`legacy subscription for ${event} failed`, error);
      }
    };

    register(ts.GameState.events, 'reset', onReset);
    register(ts.GameState.events, 'slot', onSlot);
    register(ts.DM.events, 'view', onDialogueView);
    register(ts.DM.events, 'end', onDialogueEnd);

    const view = shellDocument.defaultView;
    if (view !== null) {
      statusPoll = view.setInterval(() => {
        if (!ready || disposed) return;
        try {
          emitStatus();
        } catch (error) {
          report('status poll failed', error);
        }
      }, statusPollMs);
    }
    shellDocument.addEventListener('visibilitychange', onVisibility);
    emitStatus(true);
  };

  const unbind = (): void => {
    clearLegacySubscriptions();
    stopPolling();
    shellDocument.removeEventListener('visibilitychange', onVisibility);
    surface = null;
    ready = false;
    started = false;
    lastDialogueId = null;
    lastStatus = UNKNOWN_STATUS;
  };

  const waitReady = async (): Promise<LegacyTS> => {
    try {
      return await host.waitFor(
        (win) => (isLegacyReady(win) ? readLegacySurface(win) : null),
        { timeoutMs: readyTimeoutMs },
      );
    } catch (error) {
      const bootFailure = readBootFailure(host.window());
      if (bootFailure !== null) throw new Error(bootFailure);
      throw error;
    }
  };

  const boot = async (): Promise<void> => {
    if (disposed) throw new Error('The legacy runtime bridge is disposed.');
    if (ready) return;
    const ts = await waitReady();
    if (disposed) return;
    bind(ts);
    if (focusOnReady) host.focus();
  };

  const start = (): Promise<void> => {
    if (disposed) return Promise.reject(new Error('The legacy runtime bridge is disposed.'));
    if (ready) return Promise.resolve();
    if (bootPromise !== null) return bootPromise;
    bootPromise = boot().finally(() => {
      bootPromise = null;
    });
    return bootPromise;
  };

  const reload = async (): Promise<void> => {
    if (disposed) throw new Error('The legacy runtime bridge is disposed.');
    unbind();
    bootPromise = null;
    host.reload();
    await start();
  };

  return {
    start,
    reload,

    isReady() {
      return ready && !disposed;
    },

    readStatus() {
      return ready ? currentStatus() : lastStatus;
    },

    subscribeStatus(listener) {
      if (disposed) return () => undefined;
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },

    snapshot(): RuntimeSnapshot | null {
      if (disposed || !ready || surface === null) return null;
      return readRuntimeSnapshot(surface, started);
    },

    dispatch(command: GameCommand): RuntimeCommandOutcome {
      // No state mutation, no events, no effects: the legacy UI is the writer.
      throw new Error(`${command.type}: ${DISPATCH_REFUSAL}`);
    },

    subscribe(listener) {
      if (disposed) return () => undefined;
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      unbind();
      eventListeners.clear();
      statusListeners.clear();
      host.dispose();
    },
  };
}

function isObject(value: unknown): value is object {
  return value !== null && typeof value === 'object';
}

function readFlag(payload: unknown, key: string): boolean {
  if (!isObject(payload)) return false;
  const value = Reflect.get(payload, key);
  return value === true;
}
