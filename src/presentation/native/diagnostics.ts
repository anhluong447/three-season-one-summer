/**
 * Native runtime counters.
 *
 * These numbers exist to prove the single-writer contract and clean teardown:
 * one session writer, one save path, one movement/render frame loop, one set of
 * active listeners. They are read by the native browser E2E; production code
 * never branches on them.
 */

export interface NativeCounters {
  /** Live sessions owned by the native composition root. */
  sessions: number;
  /** Concrete save stores wired to storage (the session's single save path). */
  saveWriters: number;
  /** Window key listeners owned by the input controller. */
  inputListeners: number;
  /** Page lifecycle listeners (pagehide, visibility, blur, pointer lock). */
  lifecycleListeners: number;
  /** DOM listeners owned by the view (buttons, name field, choices). */
  viewListeners: number;
  /** Store subscriptions that drive rendering. */
  viewSubscriptions: number;
  /** Scheduled animation frames: 0 or 1, never more. */
  animationFrames: number;
  /** Outstanding timers owned by native presentation. */
  timers: number;
}

export type NativeCountersSnapshot = Readonly<NativeCounters>;

export function createNativeCounters(): NativeCounters {
  return {
    sessions: 0,
    saveWriters: 0,
    inputListeners: 0,
    lifecycleListeners: 0,
    viewListeners: 0,
    viewSubscriptions: 0,
    animationFrames: 0,
    timers: 0,
  };
}

export function snapshotCounters(counters: NativeCounters): NativeCountersSnapshot {
  return Object.freeze({ ...counters });
}

/** After dispose every active count must be zero; called by the composition root. */
export function zeroCounters(counters: NativeCounters): void {
  counters.sessions = 0;
  counters.saveWriters = 0;
  counters.inputListeners = 0;
  counters.lifecycleListeners = 0;
  counters.viewListeners = 0;
  counters.viewSubscriptions = 0;
  counters.animationFrames = 0;
  counters.timers = 0;
}
