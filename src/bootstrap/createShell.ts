/*
 * createShell.ts — composition root for the compatibility shell.
 *
 * Concrete objects are assembled here and nowhere else:
 *   iframe host -> legacy runtime bridge -> owned game session
 *   store + controller + view (MVI)
 *
 * The playable writer is the legacy artifact inside the frame. The owned
 * session is created through the real port and disposed with the shell; it is
 * not a second state source for the mirror (see docs/LEGACY_BRIDGE.md).
 */

import { createGame, type GameSession } from '../application/session/createGame';
import { createIframeHost } from '../infrastructure/browser/iframeHost';
import { createConsoleLogger, type Logger } from '../infrastructure/diagnostics/consoleLogger';
import {
  createLegacyRuntimeBridge,
  type LegacyRuntimeBridge,
} from '../presentation/legacy/LegacyRuntimeBridge';
import {
  createShellController,
  type ShellController,
  type ShellIntent,
} from '../presentation/game/shellController';
import {
  INITIAL_SHELL_MODEL,
  toViewState,
  type ShellModel,
} from '../presentation/game/shellViewState';
import { createShellView, type ShellView } from '../presentation/ui/shellView';
import { createStore, type Store } from '../presentation/ui/store';

export interface CreateShellOptions {
  readonly root: HTMLElement;
  readonly document: Document;
  /** Artifact path or URL, resolved against the shell document. */
  readonly artifactUrl: string;
  /** Optional label for diagnostics; defaults to "shell". */
  readonly scope?: string;
  readonly logger?: Logger;
  readonly statusPollMs?: number;
  readonly focusOnReady?: boolean;
}

export interface Shell {
  readonly session: GameSession;
  readonly controller: ShellController;
  readonly bridge: LegacyRuntimeBridge;
  readonly store: Store<ShellModel>;
  readonly view: ShellView;
  dispose(): void;
}

export function createShell(options: CreateShellOptions): Shell {
  const { root, document: doc } = options;
  const logger = options.logger ?? createConsoleLogger(options.scope ?? 'shell');
  const artifactUrl = new URL(options.artifactUrl, doc.baseURI).href;

  let disposed = false;
  let controller: ShellController | null = null;

  const store = createStore<ShellModel>(INITIAL_SHELL_MODEL, {
    onListenerError(error) {
      logger.error('view listener failed', error);
    },
  });

  const dispatch = (intent: ShellIntent): void => {
    controller?.dispatch(intent);
  };

  const view = createShellView(root, {
    dispatch,
    standaloneHref: artifactUrl,
  });

  const host = createIframeHost({
    document: doc,
    container: view.frameSlot,
    src: artifactUrl,
  });

  const bridge = createLegacyRuntimeBridge({
    host,
    document: doc,
    statusPollMs: options.statusPollMs ?? 750,
    ...(options.focusOnReady === undefined ? {} : { focusOnReady: options.focusOnReady }),
    onDiagnostic(message, error) {
      logger.warn(message, error);
    },
  });

  const session = createGame({
    runtime: bridge,
    sessionId: 'legacy-shell',
    onListenerError(diagnostic) {
      logger.warn(`session ${diagnostic.kind}`, diagnostic.message);
    },
  });

  controller = createShellController({
    store,
    runtime: bridge,
    onError(error, context) {
      logger.error(`controller ${context}`, error);
    },
  });

  const unsubscribeView = store.subscribe((state) => {
    view.render(toViewState(state));
  });
  view.render(toViewState(store.get()));

  controller.start();

  return {
    session,
    controller,
    bridge,
    store,
    view,
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribeView();
      try {
        controller?.dispose();
      } catch (error) {
        logger.error('controller dispose failed', error);
      }
      try {
        session.dispose();
      } catch (error) {
        logger.error('session dispose failed', error);
      }
      try {
        view.dispose();
      } catch (error) {
        logger.error('view dispose failed', error);
      }
      store.dispose();
    },
  };
}
