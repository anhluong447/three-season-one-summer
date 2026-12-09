import { describe, expect, it } from 'vitest';
import { createLegacyRuntimeBridge } from '@presentation/legacy/LegacyRuntimeBridge.ts';
import type { LegacyFrameHost } from '@presentation/legacy/LegacyRuntimeBridge.ts';
import type { GameEvent } from '@domain/session/contracts.ts';

/*
 * Unit tests for the read-only legacy bridge. The real `window.TS` surface is
 * replaced with a structurally valid fake, and the frame host with a port that
 * resolves the probe immediately. What is proven here:
 *   - reads map legacy state to the contract snapshot without copying rules;
 *   - legacy notices become domain events, unchanged and in order;
 *   - `dispatch` refuses instead of becoming a second writer;
 *   - dispose releases legacy subscriptions and polling;
 *   - a malformed surface fails the boot with the legacy failure text.
 */

const V2_STATE = {
  version: 2,
  day: 1,
  slot: 0,
  money: 120,
  stats: { charm: 1, intellect: 2, fitness: 3 },
  affection: { mira: 0, yuki: 0, rin: 0 },
  location: { map: 'home', x: 5, y: 6, dir: 'up' },
};

interface FakeEmitter {
  readonly record: { on(event: string, listener: (...args: unknown[]) => void): () => void };
  fire(event: string, payload?: unknown): void;
  listenerCount(event: string): number;
}

function createEmitter(): FakeEmitter {
  const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
  return {
    record: {
      on(event, listener) {
        const set = handlers.get(event) ?? new Set();
        set.add(listener);
        handlers.set(event, set);
        return () => {
          set.delete(listener);
        };
      },
    },
    fire(event, payload) {
      for (const listener of Array.from(handlers.get(event) ?? [])) listener(payload);
    },
    listenerCount(event) {
      return handlers.get(event)?.size ?? 0;
    },
  };
}

interface FakeSurface {
  readonly ts: Record<string, unknown>;
  readonly game: FakeEmitter;
  readonly dm: FakeEmitter;
  readonly mutators: { save: number; load: number; newGame: number; loadSlot: number; openTitle: number };
  setState(next: unknown): void;
}

function createSurface(initial: unknown = V2_STATE): FakeSurface {
  const game = createEmitter();
  const dm = createEmitter();
  const mutators = { save: 0, load: 0, newGame: 0, loadSlot: 0, openTitle: 0 };
  let state = initial;

  const ts: Record<string, unknown> = {
    GameState: {
      version: 2,
      day: 1,
      slot: 0,
      ending: null,
      location: V2_STATE.location,
      events: game.record,
      serialize: () => state,
      weather: () => 'rain',
    },
    DM: { active: false, view: null, session: null, events: dm.record },
    Flow: { events: createEmitter().record },
    UI: { mode: 'game', root: {} },
    Data: {
      maps: { home: { name: 'Phòng Của Bạn' } },
      t: (_record: unknown, _field: string, fallback?: string) => fallback ?? '',
    },
    Strings: {
      get: (key: string, fallback?: string) =>
        key === 'ui.slot.morning' ? 'Buổi sáng' : fallback ?? key,
    },
    Save: {
      save: () => {
        mutators.save += 1;
        return true;
      },
      load: () => {
        mutators.load += 1;
        return true;
      },
    },
    Game: {
      newGame: () => {
        mutators.newGame += 1;
      },
      loadSlot: () => {
        mutators.loadSlot += 1;
        return true;
      },
    },
    Screens: {
      openTitle: () => {
        mutators.openTitle += 1;
        return null;
      },
    },
  };

  return {
    ts,
    game,
    dm,
    mutators,
    setState(next: unknown) {
      state = next;
      const GameState = ts['GameState'] as Record<string, unknown>;
      if (next !== null && typeof next === 'object') {
        const record = next as Record<string, unknown>;
        if (typeof record['day'] === 'number') GameState['day'] = record['day'];
        if (typeof record['slot'] === 'number') GameState['slot'] = record['slot'];
        if (typeof record['location'] === 'object') GameState['location'] = record['location'];
      }
    },
  };
}

interface FakeDocumentOptions {
  readonly bootFailure?: string;
  readonly visibility?: 'visible' | 'hidden';
}

interface FakeShellDocument {
  readonly document: Document;
  readonly pollStarts: () => number;
  readonly visibilityListeners: () => number;
  readonly setVisibility: (value: 'visible' | 'hidden') => void;
}

function createDocument(options: FakeDocumentOptions = {}): FakeShellDocument {
  let polls = 0;
  const listeners = new Set<() => void>();
  let visibility = options.visibility ?? 'visible';
  const boot = options.bootFailure === undefined ? null : { textContent: options.bootFailure };

  const fake = {
    getElementById: (id: string) => (id === 'boot' ? boot : null),
    get visibilityState() {
      return visibility;
    },
    defaultView: {
      setInterval: () => {
        polls += 1;
        return 1;
      },
    },
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'visibilitychange') listeners.add(listener);
    },
    removeEventListener: (type: string, listener: () => void) => {
      if (type === 'visibilitychange') listeners.delete(listener);
    },
  };

  return {
    document: fake as unknown as Document,
    pollStarts: () => polls,
    visibilityListeners: () => listeners.size,
    setVisibility(value) {
      visibility = value;
      for (const listener of Array.from(listeners)) listener();
    },
  };
}

interface Harness {
  readonly host: LegacyFrameHost;
  readonly calls: { focus: number; reload: number; dispose: number };
}

function createHost(win: unknown): Harness {
  const calls = { focus: 0, reload: 0, dispose: 0 };
  const fakeWindow = win as Window;
  return {
    calls,
    host: {
      window: () => fakeWindow,
      async waitFor(probe) {
        const value = probe(fakeWindow);
        if (value === null || value === undefined) throw new Error('timed out waiting for legacy boot');
        return value;
      },
      reload: () => {
        calls.reload += 1;
      },
      focus: () => {
        calls.focus += 1;
      },
      dispose: () => {
        calls.dispose += 1;
      },
    },
  };
}

function build(options: { state?: unknown; doc?: FakeDocumentOptions } = {}) {
  const surface = createSurface(options.state);
  const doc = createDocument(options.doc);
  const { host, calls } = createHost({ document: doc.document, TS: surface.ts });
  const events: GameEvent[] = [];
  const bridge = createLegacyRuntimeBridge({
    host,
    document: doc.document,
    statusPollMs: 10,
    onDiagnostic: () => undefined,
  });
  bridge.subscribe((event) => events.push(event));
  return { surface, doc, host, calls, bridge, events };
}

describe('legacy runtime bridge reads', () => {
  it('mirrors a started playthrough as a contract snapshot', async () => {
    const { bridge, calls } = build();
    expect(bridge.snapshot()).toBeNull();
    await bridge.start();
    expect(bridge.isReady()).toBe(true);
    expect(calls.focus).toBe(1);
    const snapshot = bridge.snapshot();
    expect(snapshot?.phase).toBe('exploration');
    // The raw serialized payload is exposed by reference; createGame owns the clone.
    expect(snapshot?.state).toBe(V2_STATE);
    expect(bridge.readStatus()).toEqual({
      gamePhase: 'exploration',
      day: 1,
      slot: 'Buổi sáng',
      place: 'Phòng Của Bạn',
    });
  });

  it('reports no snapshot until the legacy state is a started V2 playthrough', async () => {
    const { bridge } = build({ state: { version: 1, day: 1 } });
    await bridge.start();
    expect(bridge.isReady()).toBe(true);
    expect(bridge.snapshot()).toBeNull();
    expect(bridge.readStatus().gamePhase).toBe('exploration');
  });

  it('maps slot notices to the domain event with legacy weather', async () => {
    const { bridge, surface, events } = build();
    await bridge.start();
    surface.setState({ ...V2_STATE, day: 2, slot: 1 });
    surface.game.fire('slot', { newDay: true });
    expect(events).toEqual([
      { type: 'slotAdvanced', day: 2, slot: 1, weather: 'rain', newDay: true },
    ]);
  });

  it('emits one dialogue event per dialogue identity and closes it on end', async () => {
    const { bridge, surface, events } = build();
    await bridge.start();
    const DM = surface.ts['DM'] as Record<string, unknown>;
    DM['active'] = true;
    DM['session'] = { id: 'mira_talk_01', opts: { kind: 'talk' } };
    surface.dm.fire('view');
    surface.dm.fire('view');
    surface.dm.fire('end');
    expect(events).toEqual([
      { type: 'dialogueStarted', dialogueId: 'mira_talk_01', kind: 'talk' },
      { type: 'dialogueEnded', dialogueId: 'mira_talk_01' },
    ]);
  });

  it('notifies status listeners only when the mirror changes', async () => {
    const { bridge, surface, doc } = build();
    const seen: string[] = [];
    bridge.subscribeStatus((status) => seen.push(status.gamePhase));
    await bridge.start();
    expect(seen).toEqual(['exploration']);
    doc.setVisibility('visible');
    expect(seen).toEqual(['exploration']);
  });
});

describe('legacy runtime bridge writes', () => {
  it('refuses command dispatch instead of becoming a second writer', async () => {
    const { bridge, surface } = build();
    await bridge.start();
    const before = surface.game.listenerCount('slot');
    expect(() => bridge.dispatch({ type: 'start', playerName: 'Alex', seed: 7 })).toThrow(
      /legacy UI is the writer|Legacy gameplay commands are owned/i,
    );
    expect(surface.mutators).toEqual({ save: 0, load: 0, newGame: 0, loadSlot: 0, openTitle: 0 });
    expect(surface.game.listenerCount('slot')).toBe(before);
  });
});

describe('legacy runtime bridge lifecycle', () => {
  it('releases legacy subscriptions, polling and the host on dispose', async () => {
    const { bridge, surface, doc, calls, events } = build();
    await bridge.start();
    expect(doc.pollStarts()).toBe(1);
    bridge.dispose();
    expect(calls.dispose).toBe(1);
    expect(surface.game.listenerCount('slot')).toBe(0);
    expect(surface.dm.listenerCount('view')).toBe(0);
    expect(doc.visibilityListeners()).toBe(0);
    surface.game.fire('slot', { newDay: true });
    expect(events).toEqual([]);
    expect(bridge.snapshot()).toBeNull();
    await expect(bridge.start()).rejects.toThrow(/disposed/);
  });

  it('unbinds the previous surface before reloading', async () => {
    const { bridge, surface, calls, events } = build();
    await bridge.start();
    await bridge.reload();
    expect(calls.reload).toBe(1);
    expect(bridge.isReady()).toBe(true);
    // The old subscription was released before rebinding: one handler, one event.
    expect(surface.game.listenerCount('slot')).toBe(1);
    surface.game.fire('slot', { newDay: false });
    expect(events).toEqual([
      { type: 'slotAdvanced', day: 1, slot: 0, weather: 'rain', newDay: false },
    ]);
  });

  it('surfaces the legacy boot failure text instead of a timeout', async () => {
    const { bridge } = build({ doc: { bootFailure: 'Failed to start: missing data bundle' } });
    await expect(bridge.start()).rejects.toThrow(/Failed to start: missing data bundle/);
    expect(bridge.isReady()).toBe(false);
  });
});
