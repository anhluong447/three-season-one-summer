/*
 * main.ts — browser entry for the Renaissance build.
 *
 * Native is the default: the new engine is the only gameplay writer and no
 * legacy artifact is fetched, framed or executed. The legacy compatibility shell
 * stays reachable only through an explicit `?mode=legacy` route and is loaded
 * lazily, so the native path does not even parse the bridge. Boot failure is
 * rendered on the page; it is never silently served by legacy.
 */

import type { Shell } from './bootstrap/createShell';
import type { NativeGame } from './bootstrap/createNativeGame';
import type { NativeCountersSnapshot } from './presentation/native/diagnostics';

type RuntimeMode = 'native' | 'legacy';

interface RuntimeReport {
  readonly runtime: RuntimeMode;
  readonly disposed: boolean;
  readonly revision: number;
  readonly counters: NativeCountersSnapshot | null;
}

interface RuntimeProbe {
  readonly runtime: RuntimeMode;
  report(): RuntimeReport;
}

declare global {
  interface Window {
    __TS_NATIVE__?: RuntimeProbe;
  }
}

function readMode(search: string): RuntimeMode {
  return new URLSearchParams(search).get('mode') === 'legacy' ? 'legacy' : 'native';
}

/** Fixed new-game seed for deterministic browser runs (`/?seed=15`); absent means platform RNG. */
function readSeed(search: string): number | undefined {
  const raw = new URLSearchParams(search).get('seed');
  if (raw === null) return undefined;
  const value = Number.parseInt(raw, 10);
  return Number.isInteger(value) ? value : undefined;
}

function readArtifactUrl(doc: Document): string {
  const meta = doc.querySelector('meta[name="legacy-artifact"]');
  const content = meta?.getAttribute('content');
  return content !== null && content !== undefined && content.length > 0
    ? content
    : 'legacy/artifact.html';
}

function renderFatal(doc: Document, root: HTMLElement, error: unknown, mode: RuntimeMode): void {
  root.className = 'shell';
  root.replaceChildren();
  root.setAttribute('aria-busy', 'false');
  const card = doc.createElement('div');
  card.className = 'shell-card';
  card.style.margin = '48px auto';
  card.style.maxWidth = '640px';

  const title = doc.createElement('h2');
  title.textContent =
    mode === 'native' ? 'Native runtime cannot start' : 'Compatibility shell cannot start';
  const body = doc.createElement('p');
  body.textContent = error instanceof Error ? error.message : String(error);
  const hint = doc.createElement('p');
  hint.textContent =
    mode === 'native'
      ? 'The native engine failed to boot. It will not fall back to the legacy artifact on its own.'
      : 'Serve the shell over HTTP (npm run dev) and generate the embedded artifact with ' +
        'node foundation/web/tools/build-legacy-artifact.mjs.';

  card.append(title, body, hint);
  if (mode === 'native') {
    const link = doc.createElement('a');
    link.className = 'shell-link';
    link.href = '?mode=legacy';
    link.textContent = 'Open the legacy compatibility build explicitly';
    card.append(link);
  }
  root.append(card);
}

let nativeGame: NativeGame | null = null;
let shell: Shell | null = null;

async function bootNative(root: HTMLElement): Promise<void> {
  const { createNativeGame } = await import('./bootstrap/createNativeGame');
  root.className = 'native';
  const seed = readSeed(window.location.search);
  const game = createNativeGame(seed === undefined ? { root, document } : { root, document, seed });
  nativeGame = game;
  window.__TS_NATIVE__ = {
    runtime: 'native',
    report() {
      const report = game.report();
      return {
        runtime: 'native',
        disposed: report.disposed,
        revision: report.revision,
        counters: report.counters,
      };
    },
  };
}

async function bootLegacy(root: HTMLElement): Promise<void> {
  const { createShell } = await import('./bootstrap/createShell');
  root.className = 'shell';
  const artifactUrl = readArtifactUrl(document);
  shell = createShell({ root, document, artifactUrl });
  window.__TS_NATIVE__ = {
    runtime: 'legacy',
    report: () => ({ runtime: 'legacy', disposed: false, revision: 0, counters: null }),
  };
}

function disposeAll(): void {
  nativeGame?.dispose();
  nativeGame = null;
  shell?.dispose();
  shell = null;
}

async function boot(): Promise<void> {
  const root = document.getElementById('shell-root');
  const mode = readMode(window.location.search);
  if (!root) {
    console.error('[three-seasons] missing #shell-root mount point');
    return;
  }
  window.addEventListener('pagehide', disposeAll, { once: true });
  window.addEventListener('pageshow', (event) => {
    // A revived BFCache page would hold a disposed runtime; boot fresh instead.
    if (event.persisted) window.location.reload();
  });
  try {
    if (mode === 'legacy') await bootLegacy(root);
    else await bootNative(root);
  } catch (error) {
    renderFatal(document, root, error, mode);
    console.error(`[three-seasons] ${mode} boot failed`, error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void boot(), { once: true });
} else {
  void boot();
}
