/*
 * main.ts — browser entry for the compatibility shell.
 *
 * The legacy artifact is a separate same-origin route, never bundled here. This
 * file only finds the mount point and shells out to the composition root.
 */

import { createShell, type Shell } from './bootstrap/createShell';

function readArtifactUrl(doc: Document): string {
  const meta = doc.querySelector('meta[name="legacy-artifact"]');
  const content = meta?.getAttribute('content');
  return content !== null && content !== undefined && content.length > 0
    ? content
    : 'legacy/artifact.html';
}

function renderFatal(doc: Document, root: HTMLElement, error: unknown): void {
  root.replaceChildren();
  const card = doc.createElement('div');
  card.className = 'shell-card';
  card.style.margin = '48px auto';
  card.style.maxWidth = '640px';

  const title = doc.createElement('h2');
  title.textContent = 'Compatibility shell cannot start';
  const body = doc.createElement('p');
  body.textContent = error instanceof Error ? error.message : String(error);
  const hint = doc.createElement('p');
  hint.textContent =
    'Serve the shell over HTTP (npm run dev) and generate the embedded artifact with ' +
    'node foundation/web/tools/build-legacy-artifact.mjs.';

  card.append(title, body, hint);
  root.append(card);
}

let shell: Shell | null = null;

function boot(): void {
  const root = document.getElementById('shell-root');
  if (!root) {
    throw new Error('Missing #shell-root mount point.');
  }
  const artifactUrl = readArtifactUrl(document);
  try {
    shell = createShell({ root, document, artifactUrl });
    window.addEventListener(
      'pagehide',
      () => {
        shell?.dispose();
        shell = null;
      },
      { once: true },
    );
  } catch (error) {
    renderFatal(document, root, error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
