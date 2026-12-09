/**
 * createNativeGame.ts — the native composition root.
 *
 * Concrete objects are assembled here and nowhere else:
 *   bundled V2 content -> ContentCatalog
 *   platform adapters (clock, RNG, storage)
 *   EngineRuntime -> GameSession (the single gameplay writer)
 *   native MVI store + controller + view + input + lifecycle
 *
 * Presentation and application never import this module, and nothing below
 * this layer constructs a runtime or a storage port. Native boot failure throws;
 * the entry point renders it instead of falling back to the legacy artifact.
 */

import type { GameSession } from '../application/session/createGame';
import { createNativeController, type NativeController } from '../presentation/native/nativeController';
import { createNativeInput, type NativeInput } from '../presentation/native/nativeInput';
import { createNativeLifecycle, type NativeLifecycle } from '../presentation/native/lifecycle';
import {
  createNativeCounters,
  snapshotCounters,
  zeroCounters,
  type NativeCounters,
  type NativeCountersSnapshot,
} from '../presentation/native/diagnostics';
import { createNativeView, type NativeView } from '../presentation/native/nativeView';
import type { NativeModel } from '../presentation/native/nativeModel';
import { INITIAL_NATIVE_MODEL } from '../presentation/native/nativeModel';
import { createPhotoCapture } from '../presentation/native/photoCapture';
import { createSettingsStore } from '../presentation/native/nativeSettings';
import type { FrameScheduler } from '../presentation/native/movementLoop';
import { createStore, type Store } from '../presentation/ui/store';
import { loadContent } from '../data/content/catalog';
import { EngineRuntime } from '../application/game/engineRuntime';
import { createGame } from '../application/session/createGame';
import { createBrowserPlatform, type NativePlatform } from '../infrastructure/browser/platform';
import { downloadSaveJson } from '../infrastructure/browser/download';
import { readContentFiles } from '../infrastructure/browser/contentFiles';

export interface NativeDiagnostics {
  readonly runtime: 'native';
  readonly disposed: boolean;
  /** Last session revision published to the view. */
  readonly revision: number;
  readonly counters: NativeCountersSnapshot;
}

export interface NativeGame {
  readonly session: GameSession;
  readonly controller: NativeController;
  readonly store: Store<NativeModel>;
  readonly view: NativeView;
  report(): NativeDiagnostics;
  dispose(): void;
}

export interface CreateNativeGameOptions {
  readonly root: HTMLElement;
  readonly document: Document;
  /** Injected platform adapters; defaults to the browser implementations. */
  readonly platform?: NativePlatform;
  /** Fixed new-game seed (tests only). */
  readonly seed?: number;
}

function createWindowScheduler(win: Window): FrameScheduler {
  return {
    request: (callback) => win.requestAnimationFrame(callback),
    cancel: (handle) => win.cancelAnimationFrame(handle),
    now: () => win.performance.now(),
  };
}

export function createNativeGame(options: CreateNativeGameOptions): NativeGame {
  const doc = options.document;
  const win = doc.defaultView;
  if (win === null) {
    throw new Error('native mode needs a browser window; the document has no defaultView');
  }

  const catalog = loadContent(readContentFiles()).catalog;
  const platform = options.platform ?? createBrowserPlatform(win);
  const counters: NativeCounters = createNativeCounters();
  const settings = createSettingsStore(platform.storage);
  let latestModel: NativeModel = INITIAL_NATIVE_MODEL;
  const capture = createPhotoCapture({ window: win, read: () => latestModel });

  let runtime: EngineRuntime;
  runtime = new EngineRuntime({
    catalog,
    now: platform.clock.now,
    random: platform.random.next,
    storage: platform.storage,
    capture,
    autosave: () => runtime.autosaveSlot(),
  });
  counters.saveWriters = 1;

  const session = createGame({ runtime, sessionId: 'native' });

  const store = createStore<NativeModel>(INITIAL_NATIVE_MODEL);
  const controller = createNativeController({
    store,
    session,
    catalog,
    counters,
    settings,
    scheduler: createWindowScheduler(win),
    nextSeed: () => options.seed ?? Math.floor(platform.random.next() * 0x7fffffff),
    onExport: (slot, payload) => downloadSaveJson(win, slot, payload),
  });

  const view = createNativeView(options.root, {
    intent: (intent) => controller.intent(intent),
    counters,
  });

  let lastRevision = 0;
  const unsubscribeView = store.subscribe((state) => {
    lastRevision = state.revision;
    latestModel = state;
    view.render(state);
  });
  counters.viewSubscriptions = 1;
  view.render(store.get());

  const input: NativeInput = createNativeInput({
    window: win,
    controller,
    counters,
    readModel: () => store.get(),
  });
  let lifecycle: NativeLifecycle;
  let disposed = false;

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    try {
      lifecycle.dispose();
    } finally {
      input.dispose();
      controller.dispose();
      unsubscribeView();
      counters.viewSubscriptions = 0;
      view.dispose();
      store.dispose();
      session.dispose();
      zeroCounters(counters);
    }
  };

  lifecycle = createNativeLifecycle({
    window: win,
    document: doc,
    counters,
    onPause() {
      input.releaseAll();
      controller.pause();
    },
    onResume() {
      controller.resume();
    },
    onDispose: dispose,
  });

  const game: NativeGame = {
    session,
    controller,
    store,
    view,
    report() {
      return Object.freeze({
        runtime: 'native' as const,
        disposed,
        revision: lastRevision,
        counters: snapshotCounters(counters),
      });
    },
    dispose,
  };

  controller.start();
  return game;
}
