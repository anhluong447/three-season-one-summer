/*
 * iframeHost.ts — same-origin browser host for the immutable legacy artifact.
 *
 * The host owns DOM lifecycle only: create the iframe, poll a readiness probe,
 * expose the frame window, recreate it for a reload and release everything on
 * dispose. It knows nothing about game commands or the legacy API surface.
 */

export interface IframeHostOptions {
  readonly document: Document;
  readonly container: HTMLElement;
  /** Artifact URL, resolved against the shell document's base URL. */
  readonly src: string;
  readonly title?: string;
  readonly pollMs?: number;
  readonly loadTimeoutMs?: number;
}

export interface WaitForOptions {
  readonly timeoutMs?: number;
  readonly pollMs?: number;
}

export interface IframeHost {
  readonly element: HTMLIFrameElement;
  readonly url: URL;
  /** Frame window while same-origin and mounted; null before load/dispose. */
  window(): Window | null;
  /** Poll a probe until it returns a non-null value; rejects on timeout. */
  waitFor<T>(probe: (win: Window) => T | null | undefined, options?: WaitForOptions): Promise<T>;
  /** Point the iframe at the artifact again (fresh document). */
  reload(): void;
  focus(): void;
  dispose(): void;
}

const DEFAULT_POLL_MS = 50;
const DEFAULT_LOAD_TIMEOUT_MS = 20_000;

export function createIframeHost(options: IframeHostOptions): IframeHost {
  const doc = options.document;
  const view = doc.defaultView;
  const base = doc.baseURI;
  const url = new URL(options.src, base);
  const shellOrigin = view?.location.origin ?? null;

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(
      `The legacy artifact must be served over HTTP(S) for same-origin access; received ${url.protocol}`,
    );
  }
  if (shellOrigin === null || url.origin !== shellOrigin) {
    throw new Error(
      `The legacy artifact must be same-origin with the shell (${url.origin} != ${String(shellOrigin)}).`,
    );
  }

  const pollMs = options.pollMs ?? DEFAULT_POLL_MS;
  const loadTimeoutMs = options.loadTimeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS;
  let disposed = false;
  let frame: HTMLIFrameElement;
  let frameWindow: Window | null = null;

  const createFrame = (): HTMLIFrameElement => {
    const iframe = doc.createElement('iframe');
    iframe.className = 'shell-frame';
    iframe.title = options.title ?? 'Three Seasons: One Summer — legacy runtime';
    iframe.src = url.href;
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    return iframe;
  };

  frame = createFrame();
  options.container.append(frame);

  const detachFrame = (): void => {
    if (frame.parentNode) frame.parentNode.removeChild(frame);
  };

  const currentWindow = (): Window | null => {
    if (disposed) return null;
    let win: Window | null = null;
    try {
      win = frame.contentWindow;
    } catch {
      return null;
    }
    if (!win) return null;
    try {
      // Reading a property on a cross-origin window throws; this also verifies
      // that the document is actually loaded before exposing it.
      void win.document.readyState;
      win.document.documentElement?.tagName;
    } catch {
      return null;
    }
    return win;
  };

  const waitFor = <T>(probe: (win: Window) => T | null | undefined, waitOptions: WaitForOptions = {}): Promise<T> => {
    const timeoutMs = waitOptions.timeoutMs ?? loadTimeoutMs;
    const interval = waitOptions.pollMs ?? pollMs;
    return new Promise<T>((resolve, reject) => {
      if (disposed) {
        reject(new Error('Legacy frame host is disposed.'));
        return;
      }
      const started = Date.now();
      let timer: ReturnType<typeof setTimeout> | null = null;
      let lastError: unknown = null;

      const finish = (): boolean => {
        if (disposed) {
          if (timer !== null) clearTimeout(timer);
          reject(new Error('Legacy frame host is disposed.'));
          return true;
        }
        const win = currentWindow();
        if (win) {
          let value: T | null | undefined;
          try {
            value = probe(win);
          } catch (error) {
            lastError = error;
            value = null;
          }
          if (value !== null && value !== undefined && value !== false) {
            frameWindow = win;
            resolve(value);
            return true;
          }
        }
        return false;
      };

      if (finish()) return;

      const tick = (): void => {
        timer = null;
        if (finish()) return;
        if (Date.now() - started >= timeoutMs) {
          const detail = lastError instanceof Error ? ` Last probe error: ${lastError.message}` : '';
          reject(new Error(`The embedded legacy runtime did not become ready within ${timeoutMs} ms.${detail}`));
          return;
        }
        timer = setTimeout(tick, interval);
      };

      timer = setTimeout(tick, interval);
    });
  };

  return {
    get element() {
      return frame;
    },
    url,
    window() {
      return frameWindow ?? currentWindow();
    },
    waitFor,
    reload() {
      if (disposed) return;
      frameWindow = null;
      detachFrame();
      frame = createFrame();
      options.container.append(frame);
    },
    focus() {
      if (disposed) return;
      try {
        frame.focus();
      } catch {
        // Focus is best-effort; a hidden frame cannot take it.
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      frameWindow = null;
      detachFrame();
    },
  };
}
