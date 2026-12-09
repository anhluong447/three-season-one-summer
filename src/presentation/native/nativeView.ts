/**
 * Native presentation view.
 *
 * One DOM tree is built once and only text, visibility and the map grid change
 * per model. Buttons report intents; nothing here reads the session, dispatches
 * commands directly or keeps a second copy of gameplay state.
 */

import type { NativeIntent } from './nativeController';
import type { NativeCounters } from './diagnostics';
import { createListenerRegistry, type ListenerRegistry } from './listeners';
import type { NativeModel, NativePhase } from './nativeModel';

export interface NativeView {
  render(model: NativeModel): void;
  dispose(): void;
}

export interface NativeViewOptions {
  readonly intent: (intent: NativeIntent) => void;
  readonly counters: NativeCounters;
}

const SCREEN_BY_PHASE: Readonly<Record<NativePhase, string>> = Object.freeze({
  booting: 'title',
  title: 'title',
  dialogue: 'dialogue',
  exploration: 'world',
  minigame: 'world',
  ending: 'ending',
  error: 'title',
});

function element<K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createNativeView(root: HTMLElement, options: NativeViewOptions): NativeView {
  const document = root.ownerDocument;
  const registry: ListenerRegistry = createListenerRegistry(options.counters, 'viewListeners');
  const intent = options.intent;

  const shell = element(document, 'div', 'native');
  const bar = element(document, 'header', 'native-bar');
  const brand = element(document, 'div', 'native-brand');
  brand.append(
    element(document, 'span', 'native-title', 'Three Seasons: One Summer'),
    element(document, 'span', 'native-badge', 'Native runtime'),
  );
  const status = element(document, 'p', 'native-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const quit = element(document, 'button', 'native-quit', 'Quit to title');
  quit.type = 'button';
  bar.append(brand, status, quit);

  const stage = element(document, 'main', 'native-stage');

  // title ------------------------------------------------------------------
  const titleScreen = element(document, 'section', 'native-screen native-title-screen');
  const titleHeading = element(document, 'h1', 'native-heading', 'One Summer, Rebuilt');
  const lede = element(
    document,
    'p',
    'native-lede',
    'Native runtime: one engine, one writer, one save path. Type a name and start.',
  );
  const nameLabel = element(document, 'label', 'native-label', 'Player name');
  nameLabel.htmlFor = 'native-name';
  const nameInput = element(document, 'input', 'native-name');
  nameInput.id = 'native-name';
  nameInput.type = 'text';
  nameInput.maxLength = 20;
  nameInput.autocomplete = 'off';
  nameInput.value = 'Alex';
  const titleRow = element(document, 'div', 'native-row');
  const startButton = element(document, 'button', 'native-start', 'Start new game');
  startButton.type = 'button';
  const continueButton = element(document, 'button', 'native-continue', 'Continue');
  continueButton.type = 'button';
  titleRow.append(startButton, continueButton);
  const saveList = element(document, 'ul', 'native-saves');
  const titleError = element(document, 'p', 'native-error');
  titleScreen.append(titleHeading, lede, nameLabel, nameInput, titleRow, saveList, titleError);

  // dialogue ---------------------------------------------------------------
  const dialogueScreen = element(document, 'section', 'native-screen native-dialogue-screen');
  const speaker = element(document, 'div', 'native-speaker');
  const line = element(document, 'p', 'native-text');
  const choices = element(document, 'div', 'native-choices');
  const dialogueHint = element(
    document,
    'p',
    'native-hint',
    'Enter / Space to continue · 1-9 or click to choose',
  );
  dialogueScreen.append(speaker, line, choices, dialogueHint);

  // world ------------------------------------------------------------------
  const worldScreen = element(document, 'section', 'native-screen native-world-screen');
  const hud = element(document, 'div', 'native-hud');
  const gridWrap = element(document, 'div', 'native-grid-wrap');
  const grid = element(document, 'div', 'native-grid');
  gridWrap.append(grid);
  const worldRow = element(document, 'div', 'native-row');
  const saveOne = element(document, 'button', 'native-save', 'Save to slot 1');
  saveOne.type = 'button';
  const saveThree = element(document, 'button', 'native-save native-save-3', 'Save to slot 3');
  saveThree.type = 'button';
  worldRow.append(saveOne, saveThree);
  const notice = element(document, 'p', 'native-notice');
  notice.setAttribute('role', 'status');
  worldScreen.append(hud, gridWrap, worldRow, notice);

  // ending -----------------------------------------------------------------
  const endingScreen = element(document, 'section', 'native-screen native-ending-screen');
  const endingHeading = element(document, 'h2', 'native-heading', 'Ending reached');
  const endingText = element(document, 'p', 'native-text');
  const returnButton = element(document, 'button', 'native-return', 'Return to title');
  returnButton.type = 'button';
  endingScreen.append(endingHeading, endingText, returnButton);

  const foot = element(
    document,
    'footer',
    'native-foot',
    'Arrows / WASD move · Enter advances dialogue · writes only to threeSeasons.renaissance.save.*',
  );

  stage.append(titleScreen, dialogueScreen, worldScreen, endingScreen);
  shell.append(bar, stage, foot);
  root.replaceChildren(shell);

  // listeners --------------------------------------------------------------
  registry.on<MouseEvent>(startButton, 'click', () => intent({ type: 'start', name: nameInput.value }));
  registry.on<MouseEvent>(continueButton, 'click', () => intent({ type: 'continue' }));
  registry.on<MouseEvent>(saveOne, 'click', () => intent({ type: 'save', slot: 1 }));
  registry.on<MouseEvent>(saveThree, 'click', () => intent({ type: 'save', slot: 3 }));
  registry.on<MouseEvent>(quit, 'click', () => intent({ type: 'returnToTitle' }));
  registry.on<MouseEvent>(returnButton, 'click', () => intent({ type: 'returnToTitle' }));
  registry.on<KeyboardEvent>(nameInput, 'keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    intent({ type: 'start', name: nameInput.value });
  });
  registry.on<MouseEvent>(choices, 'click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest('button[data-index]');
    if (!(button instanceof HTMLButtonElement)) return;
    const index = Number.parseInt(button.dataset['index'] ?? '', 10);
    if (!Number.isInteger(index)) return;
    intent({ type: 'choose', index });
  });

  const screens: Readonly<Record<string, HTMLElement>> = Object.freeze({
    title: titleScreen,
    dialogue: dialogueScreen,
    world: worldScreen,
    ending: endingScreen,
  });

  let gridKey = '';
  let renderedChoices: readonly string[] = [];

  const renderGrid = (model: NativeModel): void => {
    const key = `${model.mapId ?? ''}|${model.x ?? -1},${model.y ?? -1}|${model.mapRows.length}x${
      model.mapRows[0]?.length ?? 0
    }`;
    if (key === gridKey) {
      // Position or map unchanged: only the marker could move, which the key
      // already covers, so nothing to rebuild.
      return;
    }
    gridKey = key;
    const columns = model.mapRows[0]?.length ?? 0;
    grid.style.setProperty('--native-columns', String(columns));
    const cells: HTMLElement[] = [];
    model.mapRows.forEach((row, y) => {
      for (let x = 0; x < row.length; x += 1) {
        const tile = row.charAt(x);
        const cell = element(document, 'div', 'native-cell');
        cell.dataset['tile'] = tile;
        if (model.x === x && model.y === y) {
          cell.classList.add('is-player');
          cell.dataset['actor'] = 'player';
        }
        cells.push(cell);
      }
    });
    grid.replaceChildren(...cells);
  };

  const renderSaves = (model: NativeModel): void => {
    saveList.replaceChildren(
      ...model.saves
        .filter((entry) => entry.exists)
        .map((entry) =>
          element(
            document,
            'li',
            'native-save-entry',
            `${entry.label}: ${entry.meta ?? 'saved'}`,
          ),
        ),
    );
    if (model.saves.every((entry) => !entry.exists)) {
      saveList.replaceChildren(element(document, 'li', 'native-save-entry', 'No saves yet'));
    }
  };

  const renderChoices = (model: NativeModel): void => {
    const source = model.choices ?? [];
    const signature = source.map((choice) => `${choice.index}:${choice.text}:${choice.enabled}`).join('|');
    if (signature === renderedChoices.join('|')) return;
    renderedChoices = source.map((choice) => `${choice.index}:${choice.text}:${choice.enabled}`);
    choices.replaceChildren(
      ...source.map((choice) => {
        const button = element(document, 'button', 'native-choice');
        button.type = 'button';
        button.dataset['index'] = String(choice.index);
        button.disabled = !choice.enabled;
        button.append(
          element(document, 'span', 'native-choice-key', String(choice.index + 1)),
          element(document, 'span', 'native-choice-text', choice.text),
        );
        if (choice.hint !== null) button.title = choice.hint;
        return button;
      }),
    );
    choices.hidden = source.length === 0;
  };

  return {
    render(model) {
      const screen = SCREEN_BY_PHASE[model.phase] ?? 'title';
      for (const [name, node] of Object.entries(screens)) node.hidden = name !== screen;

      shell.dataset['phase'] = model.phase;
      shell.dataset['revision'] = String(model.revision);
      status.textContent =
        model.phase === 'booting'
          ? 'Starting native runtime…'
          : model.day === null
            ? 'Native runtime ready'
            : `${model.mapName ?? 'Unknown place'} · Day ${model.day} · ${model.timeLabel ?? ''} · ${
                model.weather ?? ''
              } · rev ${model.revision}`;
      quit.hidden = model.phase === 'title' || model.phase === 'booting';
      titleError.textContent = model.error ?? '';

      if (screen === 'title') {
        renderSaves(model);
        continueButton.disabled = !model.canContinue;
      }

      if (screen === 'dialogue') {
        speaker.textContent = model.line?.name ?? '';
        line.textContent = model.line?.text ?? '';
        dialogueHint.hidden = model.choices !== null;
        renderChoices(model);
      }

      if (screen === 'world') {
        hud.textContent = [
          `Day ${model.day ?? '?'}`,
          model.timeLabel ?? '',
          model.weather ?? '',
          model.mapName ?? '',
          `$${model.money ?? 0}`,
          `rev ${model.revision}`,
        ]
          .filter((part) => part.length > 0)
          .join(' · ');
        renderGrid(model);
        notice.textContent = model.notice ?? (model.phase === 'minigame' ? 'Minigame not wired yet' : '');
        notice.dataset['tone'] = model.notice === null ? 'idle' : 'notice';
      }

      if (screen === 'ending') {
        endingText.textContent = `The summer ends. Revision ${model.revision}.`;
      }
    },

    dispose() {
      registry.dispose();
      root.replaceChildren();
    },
  };
}
