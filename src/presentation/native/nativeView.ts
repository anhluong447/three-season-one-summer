/**
 * Native presentation view.
 *
 * One DOM tree is built once and only text, visibility, the map grid and the
 * modal body change per model. Buttons report intents; nothing here reads the
 * session, dispatches commands directly or keeps a second copy of gameplay
 * state. Pointer lock is requested here but movement/look stay in the input
 * adapter and the controller's single frame loop.
 */

import type { SaveSlot } from '../../domain/session/contracts';
import type { NativeIntent } from './nativeController';
import type { NativeCounters } from './diagnostics';
import { createListenerRegistry, type ListenerRegistry } from './listeners';
import type {
  NativeModalKind,
  NativeModel,
  NativePhase,
  NativePhoneTab,
  NativeSaveSlot,
} from './nativeModel';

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
  minigame: 'minigame',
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

function slotOf(value: string | undefined): SaveSlot {
  if (value === 'auto') return 'auto';
  if (value === '2') return 2;
  if (value === '3') return 3;
  return 1;
}

function modalTitle(labels: Readonly<Record<string, string>>, kind: NativeModalKind): string {
  switch (kind) {
    case 'phone':
      return labels['label.phone'] ?? 'Phone';
    case 'journal':
      return labels['label.tab.journal'] ?? 'Journal';
    case 'hearts':
      return labels['label.tab.hearts'] ?? 'Hearts';
    case 'items':
      return labels['label.tab.items'] ?? 'Items';
    case 'places':
      return labels['label.tab.places'] ?? 'Map';
    case 'knowledge':
      return labels['label.knowledge'] ?? 'Knowledge';
    case 'album':
      return labels['label.album'] ?? 'Album';
    case 'settings':
      return labels['label.settings'] ?? 'Settings';
    case 'saves':
      return labels['label.saveTitle'] ?? 'Saves';
    case 'import':
      return labels['label.import'] ?? 'Import';
    default:
      return '';
  }
}

function tabs(): readonly { readonly id: NativePhoneTab; readonly label: string }[] {
  return [
    { id: 'status', label: 'label.tab.status' },
    { id: 'hearts', label: 'label.tab.hearts' },
    { id: 'items', label: 'label.tab.items' },
    { id: 'journal', label: 'label.tab.journal' },
    { id: 'places', label: 'label.tab.places' },
    { id: 'system', label: 'label.tab.system' },
  ];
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
  const barActions = element(document, 'div', 'native-bar-actions');
  const phoneButton = element(document, 'button', 'native-bar-button', 'Phone');
  phoneButton.type = 'button';
  phoneButton.dataset['action'] = 'open';
  phoneButton.dataset['kind'] = 'phone';
  const savesButton = element(document, 'button', 'native-bar-button', 'Saves');
  savesButton.type = 'button';
  savesButton.dataset['action'] = 'saves';
  const settingsButton = element(document, 'button', 'native-bar-button', 'Settings');
  settingsButton.type = 'button';
  settingsButton.dataset['action'] = 'open';
  settingsButton.dataset['kind'] = 'settings';
  const quit = element(document, 'button', 'native-quit', 'Quit to title');
  quit.type = 'button';
  quit.dataset['action'] = 'returnTitle';
  barActions.append(phoneButton, savesButton, settingsButton, quit);
  bar.append(brand, status, barActions);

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
  startButton.dataset['action'] = 'start';
  const continueButton = element(document, 'button', 'native-continue', 'Continue');
  continueButton.type = 'button';
  continueButton.dataset['action'] = 'continue';
  const titleSavesButton = element(document, 'button', 'native-title-saves-button', 'Load / manage saves');
  titleSavesButton.type = 'button';
  titleSavesButton.dataset['action'] = 'saves';
  const titleImportButton = element(document, 'button', 'native-title-import-button', 'Import JSON');
  titleImportButton.type = 'button';
  titleImportButton.dataset['action'] = 'open';
  titleImportButton.dataset['kind'] = 'import';
  const titleSettingsButton = element(document, 'button', 'native-title-settings-button', 'Settings');
  titleSettingsButton.type = 'button';
  titleSettingsButton.dataset['action'] = 'open';
  titleSettingsButton.dataset['kind'] = 'settings';
  const localeRow = element(document, 'div', 'native-locale-row');
  const englishButton = element(document, 'button', 'native-locale', 'English');
  englishButton.type = 'button';
  englishButton.dataset['action'] = 'set-locale';
  englishButton.dataset['locale'] = 'en';
  const vietnameseButton = element(document, 'button', 'native-locale', 'Tiếng Việt');
  vietnameseButton.type = 'button';
  vietnameseButton.dataset['action'] = 'set-locale';
  vietnameseButton.dataset['locale'] = 'vi';
  localeRow.append(englishButton, vietnameseButton);
  titleRow.append(startButton, continueButton, titleSavesButton, titleImportButton, titleSettingsButton);
  const titleSaveList = element(document, 'ul', 'native-saves');
  const titleError = element(document, 'p', 'native-error');
  titleScreen.append(titleHeading, lede, nameLabel, nameInput, titleRow, localeRow, titleSaveList, titleError);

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
  gridWrap.dataset['action'] = 'look';
  const grid = element(document, 'div', 'native-grid');
  gridWrap.append(grid);
  const focusRow = element(document, 'div', 'native-focus-row');
  const focusLabel = element(document, 'span', 'native-focus');
  const interactButton = element(document, 'button', 'native-interact', 'Interact');
  interactButton.type = 'button';
  interactButton.dataset['action'] = 'interact';
  focusRow.append(focusLabel, interactButton);
  const worldRow = element(document, 'div', 'native-row native-world-actions');
  const photoButton = element(document, 'button', 'native-photo', 'Take photo');
  photoButton.type = 'button';
  photoButton.dataset['action'] = 'photo';
  const viewButton = element(document, 'button', 'native-view-toggle', 'First person');
  viewButton.type = 'button';
  viewButton.dataset['action'] = 'toggle-fp';
  const worldSaveButton = element(document, 'button', 'native-save', 'Save');
  worldSaveButton.type = 'button';
  worldSaveButton.dataset['action'] = 'saves';
  worldSaveButton.dataset['mode'] = 'save';
  const albumButton = element(document, 'button', 'native-album', 'Album');
  albumButton.type = 'button';
  albumButton.dataset['action'] = 'open';
  albumButton.dataset['kind'] = 'album';
  worldRow.append(photoButton, viewButton, worldSaveButton, albumButton);
  const menuPanel = element(document, 'div', 'native-menu');
  menuPanel.hidden = true;
  const menuTitle = element(document, 'h3', 'native-menu-title');
  const menuList = element(document, 'div', 'native-menu-options');
  const menuClose = element(document, 'button', 'native-menu-close', 'Close');
  menuClose.type = 'button';
  menuClose.dataset['action'] = 'close-menu';
  menuPanel.append(menuTitle, menuList, menuClose);
  const notice = element(document, 'p', 'native-notice');
  notice.setAttribute('role', 'status');
  worldScreen.append(hud, gridWrap, focusRow, worldRow, menuPanel, notice);

  // minigame ---------------------------------------------------------------
  const minigameScreen = element(document, 'section', 'native-screen native-minigame-screen');
  const minigameHeading = element(document, 'h2', 'native-heading');
  const minigameHint = element(document, 'p', 'native-hint');
  const minigameBody = element(document, 'div', 'native-minigame-body');
  const minigameSkip = element(document, 'button', 'native-mg-skip', 'Skip');
  minigameSkip.type = 'button';
  minigameSkip.dataset['action'] = 'mg-skip';
  minigameScreen.append(minigameHeading, minigameHint, minigameBody, minigameSkip);

  // ending -----------------------------------------------------------------
  const endingScreen = element(document, 'section', 'native-screen native-ending-screen');
  const endingHeading = element(document, 'h2', 'native-heading', 'Ending reached');
  const endingTitle = element(document, 'h3', 'native-ending-title');
  const endingBody = element(document, 'div', 'native-ending-body');
  const endingRow = element(document, 'div', 'native-row');
  const restartButton = element(document, 'button', 'native-restart', 'Start over');
  restartButton.type = 'button';
  restartButton.dataset['action'] = 'restart';
  const endingReturn = element(document, 'button', 'native-return', 'Return to title');
  endingReturn.type = 'button';
  endingReturn.dataset['action'] = 'returnTitle';
  const endingSaves = element(document, 'button', 'native-ending-saves', 'Load game');
  endingSaves.type = 'button';
  endingSaves.dataset['action'] = 'saves';
  endingRow.append(restartButton, endingSaves, endingReturn);
  endingScreen.append(endingHeading, endingTitle, endingBody, endingRow);

  // modal ------------------------------------------------------------------
  const modalLayer = element(document, 'div', 'native-modal-layer');
  modalLayer.hidden = true;
  const modal = element(document, 'div', 'native-modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  const modalHead = element(document, 'header', 'native-modal-head');
  const modalTitleNode = element(document, 'h2', 'native-modal-title');
  const modalClose = element(document, 'button', 'native-modal-close', 'Close');
  modalClose.type = 'button';
  modalClose.dataset['action'] = 'close-modal';
  modalHead.append(modalTitleNode, modalClose);
  const modalTabs = element(document, 'div', 'native-modal-tabs');
  const modalBody = element(document, 'div', 'native-modal-body');
  const modalError = element(document, 'p', 'native-error native-modal-error');
  modal.append(modalHead, modalTabs, modalBody, modalError);
  modalLayer.append(modal);
  stage.append(titleScreen, dialogueScreen, worldScreen, minigameScreen, endingScreen, modalLayer);

  const foot = element(
    document,
    'footer',
    'native-foot',
    'Arrows / WASD move · Enter advances · E interacts · P photo · Tab phone · Esc menu',
  );

  shell.append(bar, stage, foot);
  root.replaceChildren(shell);

  const screens: Readonly<Record<string, HTMLElement>> = Object.freeze({
    title: titleScreen,
    dialogue: dialogueScreen,
    world: worldScreen,
    minigame: minigameScreen,
    ending: endingScreen,
  });

  let current: NativeModel | null = null;
  let gridKey = '';
  let menuKey = '';
  let choicesKey = '';
  let modalKey = '';
  let armedDelete: string | null = null;

  const renderGrid = (model: NativeModel): void => {
    const actorKey = model.actors.map((actor) => `${actor.id}@${actor.x},${actor.y}`).join(';');
    const collectKey = model.collectibles.map((item) => `${item.id}@${item.x},${item.y}`).join(';');
    const focusKey = model.focus === null ? '' : `${model.focus.kind}:${model.focus.id}@${model.focus.x},${model.focus.y}`;
    const key = `${model.mapId ?? ''}|${model.x ?? -1},${model.y ?? -1}|${model.mapRows.length}x${
      model.mapRows[0]?.length ?? 0
    }|${actorKey}|${collectKey}|${focusKey}`;
    if (key === gridKey) return;
    gridKey = key;
    const columns = model.mapRows[0]?.length ?? 0;
    grid.style.setProperty('--native-columns', String(columns));
    const actorsByCell = new Map<string, string[]>();
    for (const actor of model.actors) {
      const cellKey = `${actor.x},${actor.y}`;
      const list = actorsByCell.get(cellKey) ?? [];
      list.push(`${actor.kind}:${actor.id}`);
      actorsByCell.set(cellKey, list);
    }
    const collectiblesByCell = new Map<string, string[]>();
    for (const item of model.collectibles) {
      const cellKey = `${item.x},${item.y}`;
      const list = collectiblesByCell.get(cellKey) ?? [];
      list.push(item.id);
      collectiblesByCell.set(cellKey, list);
    }
    const cells: HTMLElement[] = [];
    model.mapRows.forEach((row, y) => {
      for (let x = 0; x < row.length; x += 1) {
        const tile = row.charAt(x);
        const cell = element(document, 'div', 'native-cell');
        cell.dataset['tile'] = tile;
        const at = `${x},${y}`;
        if (model.x === x && model.y === y) {
          cell.classList.add('is-player');
          cell.dataset['actor'] = 'player';
        }
        const actors = actorsByCell.get(at);
        if (actors !== undefined && actors.length > 0) {
          cell.dataset['actors'] = actors.join('|');
          cell.classList.add('has-actor');
        }
        const items = collectiblesByCell.get(at);
        if (items !== undefined && items.length > 0) {
          cell.dataset['collectibles'] = items.join('|');
          cell.classList.add('has-collectible');
        }
        if (model.focus?.x === x && model.focus?.y === y) {
          cell.classList.add('is-focus');
        }
        cells.push(cell);
      }
    });
    grid.replaceChildren(...cells);
  };

  const renderMenu = (model: NativeModel): void => {
    const menu = model.menu;
    if (menu === null) {
      menuPanel.hidden = true;
      menuKey = '';
      return;
    }
    const key = `${menu.targetId}|${menu.options.map((option) => `${option.id}:${option.enabled}`).join('|')}|${model.settings.locale}`;
    menuPanel.hidden = false;
    if (key === menuKey) return;
    menuKey = key;
    menuTitle.textContent = menu.title;
    menuList.replaceChildren(
      ...menu.options.map((option, index) => {
        const wrapper = element(document, 'div', 'native-menu-option');
        const button = element(document, 'button', 'native-menu-button');
        button.type = 'button';
        button.disabled = !option.enabled;
        button.dataset['action'] = 'menu-option';
        button.dataset['option'] = option.id;
        button.append(
          element(document, 'span', 'native-menu-key', String(index + 1)),
          element(document, 'span', 'native-menu-label', option.label),
        );
        wrapper.append(button);
        if (option.description.length > 0) {
          wrapper.append(element(document, 'p', 'native-menu-desc', option.description));
        }
        if (option.reason !== null) {
          wrapper.append(element(document, 'p', 'native-menu-reason', option.reason));
        }
        return wrapper;
      }),
    );
  };

  const renderChoices = (model: NativeModel): void => {
    const source = model.choices ?? [];
    const key = source.map((choice) => `${choice.index}:${choice.text}:${choice.enabled}:${choice.hint ?? ''}`).join('|');
    dialogueHint.hidden = source.length > 0;
    if (key === choicesKey) return;
    choicesKey = key;
    choices.replaceChildren(
      ...source.map((choice) => {
        const button = element(document, 'button', 'native-choice');
        button.type = 'button';
        button.dataset['action'] = 'choose';
        button.dataset['index'] = String(choice.index);
        button.disabled = !choice.enabled;
        button.append(
          element(document, 'span', 'native-choice-key', String(choice.index + 1)),
          element(document, 'span', 'native-choice-text', choice.text),
        );
        if (choice.hint !== null) {
          button.title = choice.hint;
          button.append(element(document, 'span', 'native-choice-hint', choice.hint));
        }
        return button;
      }),
    );
    choices.hidden = source.length === 0;
  };

  const meterBar = (document: Document, className: string): HTMLElement => {
    const track = element(document, 'div', `native-bar-track ${className}`);
    const zone = element(document, 'div', 'native-zone');
    const marker = element(document, 'div', 'native-marker');
    track.append(zone, marker);
    return track;
  };

  const renderMinigame = (model: NativeModel): void => {
    const view = model.minigame;
    const family = view?.game ?? null;
    const headingByGame: Readonly<Record<string, string>> = Object.freeze({
      race: model.labels['mg.raceTitle'] ?? 'Race',
      quiz: model.labels['mg.quizTitle'] ?? 'Quiz',
      piano: model.labels['mg.pianoTitle'] ?? 'Piano',
      fishing: model.labels['mg.fishTitle'] ?? 'Fishing',
      cooking: model.labels['mg.cookTitle'] ?? 'Cooking',
    });
    minigameHeading.textContent = family === null ? '' : headingByGame[family] ?? family;
    minigameHint.textContent = model.labels['mg.how'] ?? '';
    if (family === null) {
      minigameBody.replaceChildren(element(document, 'p', 'native-text', '…'));
      return;
    }
    const round = model.labels['mg.round'] ?? 'Round';
    const scoreLabel = model.labels['mg.score'] ?? 'Score';
    const progress = model.labels['mg.progress'] ?? 'Progress';
    const tierLabel = model.labels['mg.tier'] ?? 'Tier';
    const nodes: HTMLElement[] = [];
    if (view === null) {
      minigameBody.replaceChildren(element(document, 'p', 'native-text', '…'));
      return;
    }
    if (view.game === 'race') {
      const message =
        view.state === 'wait'
          ? model.labels['mg.waiting'] ?? 'Wait…'
          : view.state === 'go'
            ? model.labels['mg.go'] ?? 'GO!'
            : view.finished
              ? `${scoreLabel}: ${view.result?.tier ?? 0}`
              : '';
      nodes.push(
        element(
          document,
          'p',
          'native-mg-line',
          `${round} ${view.round}/${view.rounds} · ${view.timer.toFixed(2)}s${
            view.reaction === null ? '' : ` · ${model.labels['mg.reaction'] ?? 'Reaction'} ${view.reaction.toFixed(2)}s`
          }`,
        ),
        element(document, 'p', 'native-mg-message', message),
      );
      if (!view.finished) {
        nodes.push(minigamePressButton(document, model.labels['mg.go'] ?? 'Press'));
      }
    } else if (view.game === 'quiz') {
      nodes.push(
        element(document, 'p', 'native-mg-line', `${progress} ${view.index + 1}/${view.total} · ${view.remaining.toFixed(0)}s`),
        element(document, 'p', 'native-mg-question', view.question ?? ''),
      );
      const options = element(document, 'div', 'native-mg-options');
      options.append(
        ...view.options.map((option, index) => {
          const button = element(document, 'button', 'native-mg-option');
          button.type = 'button';
          button.disabled = view.locked || view.finished;
          button.dataset['action'] = 'mg-press';
          button.dataset['value'] = String(index);
          button.append(
            element(document, 'span', 'native-choice-key', String(index + 1)),
            element(document, 'span', 'native-choice-text', option),
          );
          return button;
        }),
      );
      nodes.push(options);
      nodes.push(
        element(
          document,
          'p',
          'native-mg-line',
          `${scoreLabel}: ${view.correct} · ${tierLabel}: ${view.result?.tier ?? '-'}`,
        ),
      );
    } else if (view.game === 'piano') {
      nodes.push(
        element(
          document,
          'p',
          'native-mg-line',
          `${progress} ${view.hits}/${view.total} · ${model.labels['mg.combo'] ?? 'Combo'} ${view.combo}`,
        ),
      );
      const lanes = element(document, 'div', 'native-mg-lanes');
      lanes.append(
        ...Array.from({ length: 4 }, (_unused, lane) => {
          const button = element(document, 'button', 'native-mg-lane', ['A', 'S', 'D', 'F'][lane] ?? String(lane));
          button.type = 'button';
          button.dataset['action'] = 'mg-press';
          button.dataset['value'] = String(lane);
          button.disabled = view.finished;
          return button;
        }),
      );
      nodes.push(lanes, element(document, 'p', 'native-mg-line', `${scoreLabel}: ${view.result?.tier ?? '-'}`));
    } else {
      const track = meterBar(document, `native-bar-track-${view.game}`);
      const zone = track.querySelector<HTMLElement>('.native-zone');
      const marker = track.querySelector<HTMLElement>('.native-marker');
      if (zone !== null) {
        zone.style.left = `${Math.max(0, (view.zoneCenter - view.zoneWidth / 2) * 100)}%`;
        zone.style.width = `${Math.max(2, view.zoneWidth * 100)}%`;
      }
      if (marker !== null) marker.style.left = `${Math.max(0, Math.min(1, view.marker)) * 100}%`;
      const meta =
        view.game === 'fishing'
          ? `${round} ${view.cast}/${view.casts} · ${view.timer.toFixed(1)}s · ${scoreLabel} ${view.score}`
          : `${progress} ${view.step}/${view.steps} · ${view.timer.toFixed(1)}s · ${scoreLabel} ${view.points}`;
      nodes.push(element(document, 'p', 'native-mg-line', meta), track);
      if (!view.finished) nodes.push(minigamePressButton(document, model.labels['mg.go'] ?? 'Press'));
      nodes.push(
        element(document, 'p', 'native-mg-line', `${tierLabel}: ${view.result?.tier ?? '-'} · ${view.state}`),
      );
    }
    minigameBody.replaceChildren(...nodes);
    minigameSkip.hidden = view.finished;
  };

  const minigamePressButton = (document: Document, label: string): HTMLButtonElement => {
    const button = element(document, 'button', 'native-mg-press', label);
    button.type = 'button';
    button.dataset['action'] = 'mg-press';
    return button;
  };

  const saveRow = (model: NativeModel, entry: NativeSaveSlot): HTMLElement => {
    const mode = model.modal?.mode ?? 'load';
    const row = element(document, 'li', 'native-save-row');
    row.dataset['slot'] = entry.slot;
    row.dataset['exists'] = entry.exists ? 'true' : 'false';
    const label = element(document, 'div', 'native-save-label', entry.label);
    const meta = element(
      document,
      'div',
      'native-save-meta',
      entry.exists
        ? entry.meta ?? ''
        : entry.corrupt
          ? model.labels['label.corrupt'] ?? 'Unreadable save'
          : model.labels['label.empty'] ?? 'Empty',
    );
    row.append(label, meta);
    const actions = element(document, 'div', 'native-save-actions');
    if (mode === 'save' && entry.slot !== 'auto') {
      const save = element(document, 'button', 'native-save-write');
      save.type = 'button';
      save.dataset['action'] = 'save-slot';
      save.dataset['slot'] = entry.slot;
      save.textContent = entry.exists
        ? model.labels['label.overwrite'] ?? 'Overwrite'
        : model.labels['label.save'] ?? 'Save';
      actions.append(save);
    }
    if (entry.exists) {
      const load = element(document, 'button', 'native-save-load');
      load.type = 'button';
      load.dataset['action'] = 'load-slot';
      load.dataset['slot'] = entry.slot;
      load.textContent = model.labels['label.load'] ?? 'Load';
      const exportButton = element(document, 'button', 'native-save-export');
      exportButton.type = 'button';
      exportButton.dataset['action'] = 'export-slot';
      exportButton.dataset['slot'] = entry.slot;
      exportButton.textContent = model.labels['label.export'] ?? 'Export';
      const remove = element(document, 'button', 'native-save-delete');
      remove.type = 'button';
      remove.dataset['action'] = 'delete-slot';
      remove.dataset['slot'] = entry.slot;
      remove.textContent =
        armedDelete === entry.slot
          ? model.labels['label.confirmDelete'] ?? 'Confirm delete'
          : model.labels['label.delete'] ?? 'Delete';
      actions.append(load, exportButton, remove);
    }
    row.append(actions);
    return row;
  };

  const renderSaveManager = (model: NativeModel): readonly HTMLElement[] => {
    const nodes: HTMLElement[] = [
      element(
        document,
        'p',
        'native-modal-lede',
        model.modal?.mode === 'save'
          ? model.labels['label.saveTitle'] ?? 'Save game'
          : model.labels['label.loadTitle'] ?? 'Load game',
      ),
    ];
    const list = element(document, 'ul', 'native-save-list');
    list.append(...model.saves.map((entry) => saveRow(model, entry)));
    if (model.saves.every((entry) => !entry.exists)) {
      list.append(element(document, 'li', 'native-save-row', model.labels['label.noSaves'] ?? 'No saves yet'));
    }
    nodes.push(list);
    const importButton = element(document, 'button', 'native-import-open');
    importButton.type = 'button';
    importButton.dataset['action'] = 'open';
    importButton.dataset['kind'] = 'import';
    importButton.textContent = model.labels['label.import'] ?? 'Import JSON';
    nodes.push(importButton);
    return nodes;
  };

  const renderImport = (model: NativeModel): readonly HTMLElement[] => {
    const help = element(document, 'p', 'native-modal-lede', model.labels['label.importHelp'] ?? '');
    const fileLabel = element(document, 'label', 'native-label', 'JSON file');
    const file = element(document, 'input', 'native-import-file');
    file.type = 'file';
    file.accept = 'application/json,.json';
    fileLabel.append(file);
    const area = element(document, 'textarea', 'native-import-text');
    area.placeholder = '{ "meta": …, "state": … }';
    area.rows = 10;
    const run = element(document, 'button', 'native-import-run', model.labels['label.import'] ?? 'Import JSON');
    run.type = 'button';
    run.dataset['action'] = 'import-run';
    return [help, fileLabel, area, run];
  };

  const renderSettings = (model: NativeModel): readonly HTMLElement[] => {
    const labels = model.labels;
    const rowFor = (labelText: string, controls: HTMLElement[]): HTMLElement => {
      const row = element(document, 'div', 'native-setting');
      row.append(element(document, 'span', 'native-setting-label', labelText), ...controls);
      return row;
    };
    const option = (
      action: string,
      labelText: string,
      field: string,
      value: string,
      active: boolean,
    ): HTMLButtonElement => {
      const button = element(document, 'button', 'native-setting-option');
      button.type = 'button';
      button.dataset['action'] = action;
      button.dataset['field'] = field;
      button.dataset['value'] = value;
      button.textContent = labelText;
      button.classList.toggle('is-active', active);
      return button;
    };
    const localeNode = rowFor(labels['label.settingsLocale'] ?? 'Language', [
      option('set-locale', labels['label.localeEn'] ?? 'English', 'locale', 'en', model.settings.locale === 'en'),
      option('set-locale', labels['label.localeVi'] ?? 'Tiếng Việt', 'locale', 'vi', model.settings.locale === 'vi'),
    ]);
    const speedNode = rowFor(labels['label.settingsText'] ?? 'Text speed', [
      option('set-speed', labels['label.speedSlow'] ?? 'Slow', 'textSpeed', '0', model.settings.textSpeed === 0),
      option('set-speed', labels['label.speedNormal'] ?? 'Normal', 'textSpeed', '1', model.settings.textSpeed === 1),
      option('set-speed', labels['label.speedFast'] ?? 'Fast', 'textSpeed', '2', model.settings.textSpeed === 2),
      option('set-speed', labels['label.speedFastest'] ?? 'Fastest', 'textSpeed', '3', model.settings.textSpeed === 3),
    ]);
    const graphicsNode = rowFor(labels['label.settingsGraphics'] ?? 'Graphics', [
      option('set-graphics', labels['label.gfxHd'] ?? 'HD-2D', 'graphics', 'hd2d', model.settings.graphics === 'hd2d'),
      option('set-graphics', labels['label.gfx3d'] ?? '3D', 'graphics', '3d', model.settings.graphics === '3d'),
    ]);
    const viewNode = rowFor(labels['label.settingsView'] ?? 'View', [
      option('set-view', labels['label.viewTp'] ?? 'Third person', 'view', 'tp', model.settings.view === 'tp'),
      option('set-view', labels['label.viewFp'] ?? 'First person', 'view', 'fp', model.settings.view === 'fp'),
    ]);
    const volume = (field: 'master' | 'music' | 'sfx', labelText: string): HTMLElement => {
      const input = element(document, 'input', 'native-setting-range');
      input.type = 'range';
      input.min = '0';
      input.max = '10';
      input.step = '1';
      input.value = String(model.settings[field]);
      input.dataset['setting'] = field;
      return rowFor(`${labelText}: ${model.settings[field]}`, [input]);
    };
    return [
      localeNode,
      speedNode,
      graphicsNode,
      viewNode,
      volume('master', labels['label.settingsMaster'] ?? 'Master volume'),
      volume('music', labels['label.settingsMusic'] ?? 'Music volume'),
      volume('sfx', labels['label.settingsSfx'] ?? 'Sound effects'),
      element(
        document,
        'p',
        'native-modal-lede',
        'Audio levels are saved preferences; the native build has no audio engine yet.',
      ),
    ];
  };

  const renderTabBody = (model: NativeModel, tab: NativePhoneTab): readonly HTMLElement[] => {
    const labels = model.labels;
    switch (tab) {
      case 'status': {
        const heroines = element(document, 'ul', 'native-heroine-list');
        heroines.append(
          ...model.affection.map((heroine) => {
            const row = element(document, 'li', 'native-heroine');
            row.dataset['heroine'] = heroine.id;
            row.append(
              element(document, 'span', 'native-heroine-name', heroine.name),
              element(
                document,
                'span',
                'native-heroine-meta',
                `${heroine.hearts} ♥ · ${heroine.status}${heroine.stage.length > 0 ? ' · ' + heroine.stage : ''}`,
              ),
            );
            return row;
          }),
        );
        const stats = element(document, 'p', 'native-modal-lede');
        stats.textContent = model.stats.map((stat) => `${stat.id} ${stat.value}`).join(' · ');
        return [
          element(
            document,
            'p',
            'native-modal-lede',
            `${labels['label.day'] ?? 'Day'} ${model.day ?? '?'} · ${model.timeLabel ?? ''} · ${
              model.weather ?? ''
            } · ${model.money ?? 0} ${labels['label.money'] ?? 'coins'}`,
          ),
          stats,
          heroines,
        ];
      }
      case 'hearts': {
        const list = element(document, 'ul', 'native-heroine-list');
        list.append(
          ...model.affection.map((heroine) => {
            const row = element(document, 'li', 'native-heroine');
            row.dataset['heroine'] = heroine.id;
            row.append(
              element(document, 'span', 'native-heroine-name', heroine.name),
              element(
                document,
                'span',
                'native-heroine-meta',
                `${heroine.hearts} ♥ · ${heroine.status} · ${heroine.affection}`,
              ),
            );
            return row;
          }),
        );
        const promises = element(document, 'ul', 'native-promise-list');
        promises.append(
          ...model.promises.map((promise) => {
            const row = element(document, 'li', 'native-promise');
            row.append(
              element(document, 'span', 'native-promise-title', promise.title),
              element(document, 'span', 'native-promise-meta', `${promise.status} · Day ${promise.dueDay}`),
            );
            return row;
          }),
        );
        if (model.promises.length === 0) {
          promises.append(element(document, 'li', 'native-promise', labels['label.none'] ?? 'None yet'));
        }
        return [
          list,
          element(document, 'h3', 'native-modal-subhead', labels['label.promises'] ?? 'Promises'),
          promises,
        ];
      }
      case 'items': {
        const list = element(document, 'ul', 'native-item-list');
        list.append(
          ...model.items.map((item) => {
            const row = element(document, 'li', 'native-item');
            row.dataset['item'] = item.id;
            row.append(
              element(document, 'span', 'native-item-name', `${item.name} ×${item.count}`),
              element(document, 'span', 'native-item-desc', item.description),
            );
            return row;
          }),
        );
        if (model.items.length === 0) list.append(element(document, 'li', 'native-item', labels['label.none'] ?? 'None yet'));
        return [list];
      }
      case 'journal': {
        const list = element(document, 'ul', 'native-journal-list');
        list.append(
          ...model.journal
            .slice()
            .reverse()
            .map((entry) => {
              const row = element(document, 'li', 'native-journal-entry');
              row.append(
                element(document, 'span', 'native-journal-day', `Day ${entry.day}`),
                element(document, 'span', 'native-journal-title', entry.title),
                element(document, 'span', 'native-journal-text', entry.text),
              );
              return row;
            }),
        );
        if (model.journal.length === 0) {
          list.append(element(document, 'li', 'native-journal-entry', labels['label.none'] ?? 'None yet'));
        }
        return [list];
      }
      case 'places': {
        const list = element(document, 'ul', 'native-schedule-list');
        list.append(
          ...model.schedules.map((sighting) => {
            const row = element(document, 'li', 'native-schedule');
            row.append(
              element(document, 'span', 'native-schedule-heroine', sighting.heroineName),
              element(document, 'span', 'native-schedule-map', `${sighting.mapName} · ${sighting.weather}`),
            );
            return row;
          }),
        );
        if (model.schedules.length === 0) {
          list.append(element(document, 'li', 'native-schedule', labels['label.none'] ?? 'None yet'));
        }
        return [
          element(document, 'p', 'native-modal-lede', model.mapName ?? ''),
          element(document, 'h3', 'native-modal-subhead', labels['label.forecast'] ?? 'Forecast'),
          list,
        ];
      }
      case 'system':
      default: {
        const save = element(document, 'button', 'native-system-save', labels['label.saveTitle'] ?? 'Save game');
        save.type = 'button';
        save.dataset['action'] = 'saves';
        save.dataset['mode'] = 'save';
        const load = element(document, 'button', 'native-system-load', labels['label.loadTitle'] ?? 'Load game');
        load.type = 'button';
        load.dataset['action'] = 'saves';
        const settingsOpen = element(document, 'button', 'native-system-settings', labels['label.settings'] ?? 'Settings');
        settingsOpen.type = 'button';
        settingsOpen.dataset['action'] = 'open';
        settingsOpen.dataset['kind'] = 'settings';
        const quitButton = element(document, 'button', 'native-system-quit', labels['label.quit'] ?? 'Quit to title');
        quitButton.type = 'button';
        quitButton.dataset['action'] = 'returnTitle';
        const row = element(document, 'div', 'native-modal-row');
        row.append(save, load, settingsOpen, quitButton);
        return [row];
      }
    }
  };

  const renderKnowledge = (model: NativeModel): readonly HTMLElement[] => {
    const labels = model.labels;
    const schedules = element(document, 'ul', 'native-schedule-list');
    schedules.append(
      ...model.schedules.map((sighting) => {
        const row = element(document, 'li', 'native-schedule');
        row.append(
          element(document, 'span', 'native-schedule-heroine', sighting.heroineName),
          element(document, 'span', 'native-schedule-map', `${sighting.mapName} · ${sighting.weather}`),
        );
        return row;
      }),
    );
    if (model.schedules.length === 0) {
      schedules.append(element(document, 'li', 'native-schedule', labels['label.none'] ?? 'None yet'));
    }
    const gifts = element(document, 'ul', 'native-gift-list');
    gifts.append(
      ...model.giftKnowledge.map((entry) => {
        const row = element(document, 'li', 'native-gift');
        row.append(
          element(document, 'span', 'native-gift-heroine', entry.heroineName),
          element(document, 'span', 'native-gift-item', `${entry.itemName} · ${entry.level}`),
        );
        return row;
      }),
    );
    if (model.giftKnowledge.length === 0) {
      gifts.append(element(document, 'li', 'native-gift', labels['label.none'] ?? 'None yet'));
    }
    return [
      element(document, 'h3', 'native-modal-subhead', labels['label.tab.places'] ?? 'Map'),
      schedules,
      element(document, 'h3', 'native-modal-subhead', labels['label.affection'] ?? 'Hearts'),
      gifts,
    ];
  };

  const renderModal = (model: NativeModel): void => {
    const state = model.modal;
    if (state === null) {
      modalLayer.hidden = true;
      modalKey = '';
      return;
    }
    const kind = state.kind;
    modalLayer.hidden = false;
    modalTitleNode.textContent =
      kind === 'saves' && (state.mode ?? 'load') === 'load'
        ? model.labels['label.loadTitle'] ?? 'Load game'
        : modalTitle(model.labels, kind);
    modalError.textContent = model.error ?? '';
    const savesKey = model.saves.map((entry) => `${entry.slot}:${entry.exists}:${entry.meta ?? ''}`).join(',');
    const key = `${kind}|${state.tab ?? ''}|${state.mode ?? ''}|${armedDelete ?? ''}|${model.settings.locale}|${model.revision}|${savesKey}|${model.error ?? ''}`;
    if (key === modalKey) {
      const body = modalBody.querySelector<HTMLTextAreaElement>('.native-import-text');
      if (body !== null && kind === 'import') body.dataset['keep'] = 'true';
      return;
    }
    modalKey = key;
    modalTabs.replaceChildren();
    modalTabs.hidden = kind !== 'phone';
    if (kind === 'phone') {
      const active = state.tab ?? 'status';
      const tabRow = element(document, 'div', 'native-tab-row');
      tabRow.append(
        ...tabs().map((tab) => {
          const button = element(document, 'button', 'native-tab');
          button.type = 'button';
          button.dataset['action'] = 'tab';
          button.dataset['tab'] = tab.id;
          button.textContent = model.labels[tab.label] ?? tab.id;
          button.classList.toggle('is-active', tab.id === active);
          return button;
        }),
      );
      modalTabs.append(tabRow);
      modalBody.replaceChildren(...renderTabBody(model, active));
      return;
    }
    if (kind === 'saves') {
      modalBody.replaceChildren(...renderSaveManager(model));
      return;
    }
    if (kind === 'import') {
      modalBody.replaceChildren(...renderImport(model));
      return;
    }
    if (kind === 'settings') {
      modalBody.replaceChildren(...renderSettings(model));
      return;
    }
    if (kind === 'knowledge') {
      modalBody.replaceChildren(...renderKnowledge(model));
      return;
    }
    if (kind === 'album') {
      const gridNode = element(document, 'div', 'native-album-grid');
      gridNode.append(
        ...model.photos.map((photo) => {
          const card = element(document, 'figure', 'native-photo-card');
          card.dataset['photo'] = photo.id;
          if (photo.img !== null) {
            const image = element(document, 'img', 'native-photo-img');
            image.src = photo.img;
            image.alt = `${photo.place} · Day ${photo.day}`;
            card.append(image);
          }
          const caption = element(
            document,
            'figcaption',
            'native-photo-meta',
            `Day ${photo.day} · ${photo.place}${photo.who === null ? '' : ' · ' + photo.who}`,
          );
          const remove = element(document, 'button', 'native-photo-delete', model.labels['label.deletePhoto'] ?? 'Delete photo');
          remove.type = 'button';
          remove.dataset['action'] = 'delete-photo';
          remove.dataset['photo'] = photo.id;
          card.append(caption, remove);
          return card;
        }),
      );
      if (model.photos.length === 0) {
        gridNode.append(element(document, 'p', 'native-modal-lede', model.labels['label.none'] ?? 'No photos yet.'));
      }
      modalBody.replaceChildren(gridNode);
      return;
    }
    const tab = kind === 'journal' || kind === 'hearts' || kind === 'items' || kind === 'places' ? kind : 'status';
    modalBody.replaceChildren(...renderTabBody(model, tab));
  };

  // input ------------------------------------------------------------------
  const onClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const node = target.closest<HTMLElement>('[data-action]');
    if (node === null) return;
    const action = node.dataset['action'];
    switch (action) {
      case 'start':
        intent({ type: 'start', name: nameInput.value });
        return;
      case 'continue':
        intent({ type: 'continue' });
        return;
      case 'restart':
        intent({ type: 'restart' });
        return;
      case 'returnTitle':
        intent({ type: 'returnToTitle' });
        return;
      case 'saves':
        intent({ type: 'openModal', kind: 'saves', mode: node.dataset['mode'] === 'save' ? 'save' : 'load' });
        return;
      case 'open': {
        const kind = node.dataset['kind'];
        if (
          kind === 'phone' ||
          kind === 'journal' ||
          kind === 'hearts' ||
          kind === 'items' ||
          kind === 'places' ||
          kind === 'knowledge' ||
          kind === 'album' ||
          kind === 'settings' ||
          kind === 'saves' ||
          kind === 'import'
        ) {
          intent({ type: 'openModal', kind });
        }
        return;
      }
      case 'close-modal':
        armedDelete = null;
        intent({ type: 'closeModal' });
        return;
      case 'close-menu':
        intent({ type: 'closeMenu' });
        return;
      case 'tab': {
        const tab = node.dataset['tab'];
        if (
          tab === 'status' ||
          tab === 'hearts' ||
          tab === 'items' ||
          tab === 'journal' ||
          tab === 'places' ||
          tab === 'system'
        ) {
          intent({ type: 'setModalTab', tab });
        }
        return;
      }
      case 'choose':
        intent({ type: 'choose', index: Number.parseInt(node.dataset['index'] ?? '', 10) });
        return;
      case 'menu-option': {
        const optionId = node.dataset['option'];
        if (optionId !== undefined) intent({ type: 'menuOption', optionId });
        return;
      }
      case 'interact':
        intent({ type: 'interact' });
        return;
      case 'photo':
        intent({ type: 'photo' });
        return;
      case 'toggle-fp':
        intent({ type: 'toggleFirstPerson' });
        return;
      case 'look':
        if (current?.firstPerson === true) {
          const elementNode = node as HTMLElement;
          if (typeof elementNode.requestPointerLock === 'function') elementNode.requestPointerLock();
        }
        return;
      case 'load-slot':
        intent({ type: 'load', slot: slotOf(node.dataset['slot']) });
        return;
      case 'save-slot':
        intent({ type: 'save', slot: slotOf(node.dataset['slot']) });
        return;
      case 'export-slot':
        intent({ type: 'exportSave', slot: slotOf(node.dataset['slot']) });
        return;
      case 'delete-slot': {
        const slot = node.dataset['slot'] ?? '1';
        if (armedDelete === slot) {
          armedDelete = null;
          intent({ type: 'deleteSave', slot: slotOf(slot) });
        } else {
          armedDelete = slot;
          node.textContent = current?.labels['label.confirmDelete'] ?? 'Confirm delete';
        }
        return;
      }
      case 'import-run': {
        const area = modalBody.querySelector<HTMLTextAreaElement>('.native-import-text');
        intent({ type: 'importSave', payload: area?.value ?? '' });
        return;
      }
      case 'delete-photo': {
        const photoId = node.dataset['photo'];
        if (photoId !== undefined) intent({ type: 'removePhoto', photoId });
        return;
      }
      case 'set-locale': {
        const locale = node.dataset['locale'];
        if (locale === 'en' || locale === 'vi') intent({ type: 'setLocale', locale });
        return;
      }
      case 'set-speed': {
        const value = Number.parseInt(node.dataset['value'] ?? '', 10);
        if (value === 0 || value === 1 || value === 2 || value === 3) {
          intent({ type: 'setSettings', patch: { textSpeed: value } });
        }
        return;
      }
      case 'set-graphics': {
        const value = node.dataset['value'];
        if (value === 'hd2d' || value === '3d') intent({ type: 'setSettings', patch: { graphics: value } });
        return;
      }
      case 'set-view': {
        const value = node.dataset['value'];
        if (value === 'tp' || value === 'fp') intent({ type: 'setSettings', patch: { view: value } });
        return;
      }
      case 'mg-press': {
        const raw = node.dataset['value'];
        if (raw === undefined) intent({ type: 'minigamePress' });
        else intent({ type: 'minigamePress', value: Number.parseInt(raw, 10) });
        return;
      }
      case 'mg-skip':
        intent({ type: 'minigameSkip' });
        return;
      default:
        return;
    }
  };

  const onChange = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.classList.contains('native-import-file') && target instanceof HTMLInputElement) {
      const file = target.files?.[0];
      if (file === undefined) return;
      void file.text().then((text) => {
        const area = modalBody.querySelector<HTMLTextAreaElement>('.native-import-text');
        if (area !== null) area.value = text;
      });
      return;
    }
    if (target.classList.contains('native-setting-range') && target instanceof HTMLInputElement) {
      const setting = target.dataset['setting'];
      const value = Number.parseInt(target.value, 10);
      if ((setting === 'master' || setting === 'music' || setting === 'sfx') && Number.isFinite(value)) {
        intent({ type: 'setSettings', patch: { [setting]: value } });
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.target !== nameInput || event.key !== 'Enter') return;
    event.preventDefault();
    intent({ type: 'start', name: nameInput.value });
  };

  registry.on<MouseEvent>(shell, 'click', onClick);
  registry.on<Event>(shell, 'change', onChange);
  registry.on<KeyboardEvent>(shell, 'keydown', onKeyDown);

  return {
    render(model) {
      current = model;
      const screen = SCREEN_BY_PHASE[model.phase] ?? 'title';
      for (const [name, node] of Object.entries(screens)) node.hidden = name !== screen;

      shell.dataset['phase'] = model.phase;
      shell.dataset['revision'] = String(model.revision);
      shell.dataset['locale'] = model.settings.locale;
      shell.dataset['graphics'] = model.settings.graphics;
      shell.dataset['textSpeed'] = String(model.settings.textSpeed);
      status.textContent =
        model.day === null
          ? 'Native runtime ready'
          : `${model.mapName ?? 'Unknown place'} · Day ${model.day} · ${model.timeLabel ?? ''} · ${
              model.weather ?? ''
            } · rev ${model.revision}`;
      phoneButton.hidden = model.phase !== 'exploration';
      savesButton.hidden = model.phase === 'booting';
      settingsButton.hidden = model.phase === 'booting';
      quit.hidden = model.phase === 'title' || model.phase === 'booting';
      titleError.textContent = model.phase === 'title' ? model.error ?? '' : '';
      phoneButton.textContent = model.labels['label.phone'] ?? 'Phone';
      savesButton.textContent = model.labels['label.loadTitle'] ?? 'Load game';
      settingsButton.textContent = model.labels['label.settings'] ?? 'Settings';
      quit.textContent = model.labels['label.quit'] ?? 'Quit to title';

      if (screen === 'title') {
        titleHeading.textContent = model.labels['app.title'] ?? 'Three Seasons: One Summer';
        nameLabel.textContent = model.labels['label.name'] ?? 'Player name';
        startButton.textContent = model.labels['title.new'] ?? 'Start new game';
        continueButton.textContent = model.labels['title.continue'] ?? 'Continue';
        titleSavesButton.textContent = model.labels['title.saves'] ?? 'Load / manage saves';
        titleImportButton.textContent = model.labels['label.import'] ?? 'Import JSON';
        titleSettingsButton.textContent = model.labels['label.settings'] ?? 'Settings';
        continueButton.disabled = !model.canContinue;
        const saves = model.saves.filter((entry) => entry.exists);
        titleSaveList.replaceChildren(
          ...(saves.length === 0
            ? [element(document, 'li', 'native-save-entry', model.labels['label.noSaves'] ?? 'No saves yet')]
            : saves.map((entry) =>
                element(
                  document,
                  'li',
                  'native-save-entry',
                  `${entry.label}: ${entry.meta ?? ''}${entry.legacy ? ' · ' + (model.labels['label.legacy'] ?? 'Legacy') : ''}`,
                ),
              )),
        );
        englishButton.classList.toggle('is-active', model.settings.locale === 'en');
        vietnameseButton.classList.toggle('is-active', model.settings.locale === 'vi');
      }

      if (screen === 'dialogue') {
        speaker.textContent = model.line?.name ?? '';
        line.textContent = model.line?.text ?? '';
        renderChoices(model);
      }

      if (screen === 'world') {
        gridWrap.classList.toggle('is-first-person', model.firstPerson);
        hud.textContent = [
          `Day ${model.day ?? '?'}`,
          model.timeLabel ?? '',
          model.weather ?? '',
          model.mapName ?? '',
          `$${model.money ?? 0}`,
          model.stats.map((stat) => `${stat.id[0]?.toUpperCase() ?? ''}${stat.value}`).join(' '),
          `rev ${model.revision}`,
        ]
          .filter((part) => part.length > 0)
          .join(' · ');
        renderGrid(model);
        interactButton.textContent = model.labels['label.interact'] ?? 'Interact';
        photoButton.textContent = model.labels['label.photo'] ?? 'Take photo';
        worldSaveButton.textContent = model.labels['label.save'] ?? 'Save';
        albumButton.textContent = model.labels['label.album'] ?? 'Album';
        focusLabel.textContent =
          model.focus === null
            ? model.labels['label.nothing'] ?? 'Nothing in reach'
            : (model.labels['label.interact'] ?? 'Interact') + ': ' + model.focus.label;
        interactButton.disabled = model.focus === null;
        viewButton.textContent = model.firstPerson
          ? model.labels['label.viewTp'] ?? 'Third person'
          : model.labels['label.viewFp'] ?? 'First person';
        notice.textContent = model.error ?? model.notice ?? '';
        notice.dataset['tone'] = model.error !== null ? 'error' : model.notice === null ? 'idle' : 'notice';
        renderMenu(model);
      }

      if (screen === 'minigame') renderMinigame(model);

      if (screen === 'ending') {
        endingTitle.textContent = model.ending?.title ?? '';
        endingBody.replaceChildren(
          ...(model.ending?.paragraphs ?? []).map((paragraph) =>
            element(document, 'p', 'native-text', paragraph),
          ),
        );
      }

      renderModal(model);
    },

    dispose() {
      registry.dispose();
      root.replaceChildren();
    },
  };
}
