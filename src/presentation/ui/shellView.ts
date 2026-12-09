/*
 * shellView.ts — plain DOM rendering for the compatibility shell.
 *
 * The structure is built once and only mutable text/attributes change per
 * render. The embedded iframe is mounted into the stable frame slot by the
 * bootstrap, so re-rendering shell state can never reload or replace the game.
 */

import type { ShellIntent } from '../game/shellController';
import type { ShellViewState } from '../game/shellViewState';

export interface ShellViewOptions {
  readonly dispatch: (intent: ShellIntent) => void;
  readonly standaloneHref: string;
}

export interface ShellView {
  /** Stable host element for the legacy iframe. */
  readonly frameSlot: HTMLElement;
  render(state: ShellViewState): void;
  dispose(): void;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createShellView(root: HTMLElement, options: ShellViewOptions): ShellView {
  root.replaceChildren();

  const bar = element('header', 'shell-bar');
  const brand = element('div', 'shell-brand');
  brand.append(element('span', 'shell-title', 'Three Seasons: One Summer'), element('span', 'shell-badge', 'Legacy runtime'));

  const status = element('p', 'shell-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const actions = element('div', 'shell-actions');
  const reloadButton = element('button', 'shell-button', 'Reload runtime');
  reloadButton.type = 'button';
  reloadButton.title = 'Restart the embedded legacy runtime. Saves are kept.';
  const fullscreenButton = element('button', 'shell-button', 'Fullscreen');
  fullscreenButton.type = 'button';
  const standalone = element('a', 'shell-link', 'Open standalone');
  standalone.href = options.standaloneHref;
  standalone.target = '_blank';
  standalone.rel = 'noopener';
  standalone.title = 'Open the immutable legacy artifact on its own route.';
  actions.append(reloadButton, fullscreenButton, standalone);
  bar.append(brand, status, actions);

  const stage = element('section', 'shell-stage');
  stage.setAttribute('aria-label', 'Embedded legacy game');
  const frameSlot = element('div', 'shell-frame-slot');

  const overlay = element('div', 'shell-overlay');
  const overlayCard = element('div', 'shell-card');
  overlayCard.append(element('div', 'shell-spinner'));
  const overlayTitle = element('h2', '', 'Loading legacy runtime');
  overlayTitle.id = 'shell-overlay-title';
  const overlayBody = element('p');
  const overlayHint = element('p');
  overlayCard.append(overlayTitle, overlayBody, overlayHint);
  overlay.append(overlayCard);
  overlay.hidden = true;
  frameSlot.append(overlay);
  stage.append(frameSlot);

  const foot = element('footer', 'shell-foot');
  const keys = element('div', 'shell-keys');
  for (const [key, label] of [
    ['Arrows / WASD', 'move'],
    ['E / Enter', 'confirm'],
    ['Esc / Tab', 'menu'],
    ['Ctrl', 'skip'],
    ['Q', 'auto'],
    ['P', 'photo'],
  ] as const) {
    const item = element('span');
    item.append(element('b', '', key), document.createTextNode(` ${label}`));
    keys.append(item);
  }
  const note = element('div', 'shell-note', 'Click the frame to focus the game. The shell never intercepts gameplay keys.');
  foot.append(keys, note);

  root.append(bar, stage, foot);

  const onReload = (): void => options.dispatch({ type: 'reload-runtime' });
  reloadButton.addEventListener('click', onReload);

  const onFullscreen = (): void => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    if (typeof frameSlot.requestFullscreen !== 'function') return;
    void frameSlot.requestFullscreen().catch(() => {});
  };
  fullscreenButton.addEventListener('click', onFullscreen);

  const onFullscreenChange = (): void => {
    fullscreenButton.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
  };
  document.addEventListener('fullscreenchange', onFullscreenChange);

  return {
    frameSlot,

    render(state) {
      root.setAttribute('aria-busy', state.phase === 'booting' ? 'true' : 'false');
      status.dataset['tone'] = state.tone;
      status.dataset['phase'] = state.phase;
      status.replaceChildren(element('span', 'shell-dot'), document.createTextNode(state.statusLine));
      reloadButton.disabled = !state.canReload;
      fullscreenButton.disabled = state.phase === 'disposed';
      standalone.hidden = state.phase === 'disposed';

      if (state.overlay === 'none') {
        overlay.hidden = true;
        overlay.setAttribute('aria-hidden', 'true');
        return;
      }

      overlay.hidden = false;
      overlay.removeAttribute('aria-hidden');
      const spinner = overlayCard.querySelector('.shell-spinner');
      if (spinner instanceof HTMLElement) spinner.hidden = state.overlay !== 'loading';
      const retry = overlayCard.querySelector('.shell-retry');
      if (state.overlay === 'error') {
        overlayTitle.textContent = 'Legacy runtime unavailable';
        overlayBody.textContent = state.detail;
        overlayHint.replaceChildren(
          document.createTextNode('Regenerate the embedded artifact with '),
          element('code', '', 'node foundation/web/tools/build-legacy-artifact.mjs'),
          document.createTextNode(', then reload this page.'),
        );
        if (!(retry instanceof HTMLButtonElement)) {
          const button = element('button', 'shell-button shell-retry', 'Try again');
          button.type = 'button';
          button.addEventListener('click', onReload);
          overlayCard.append(button);
        }
      } else {
        overlayTitle.textContent = 'Loading legacy runtime';
        overlayBody.textContent = state.detail;
        overlayHint.textContent = 'The original single-file build runs in a same-origin frame.';
        if (retry instanceof HTMLElement) retry.remove();
      }
    },

    dispose() {
      reloadButton.removeEventListener('click', onReload);
      fullscreenButton.removeEventListener('click', onFullscreen);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (document.fullscreenElement === frameSlot) void document.exitFullscreen().catch(() => {});
      root.replaceChildren();
    },
  };
}
