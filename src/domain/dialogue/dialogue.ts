/** DOM-free dialogue graph runner, ported from `js/core/DialogueManager.js`. */

import type { ContentCatalog, DialogueChoice, DialogueGraph, DialogueNode } from '../content/types';
import type { AffectionService } from '../relationship/affection';
import type { GameState } from '../session/state';
import type {
  DialogueChoiceView,
  DialogueOptions,
  DialogueSessionInfo,
  DialogueView,
  EffectContext,
  PortraitView,
} from '../game/types';
import { cap } from '../shared/util';

export interface InlineLine {
  speaker?: string;
  expr?: string;
  text: string;
}

export interface DialogueHost {
  readonly catalog: ContentCatalog;
  readonly state: GameState;
  readonly affection: AffectionService;
  warn(message: string): void;
  emit(type: string, payload?: unknown): void;
  checkCondition(condition: unknown): boolean;
  runEffects(list: readonly string[] | string | undefined, ctx?: EffectContext): void;
}

interface SpeakerView {
  speaker: string;
  name: string;
  portrait: PortraitView | null;
  bg: string | null;
  italic: boolean;
}

interface Session {
  id: string;
  graph: DialogueGraph;
  opts: Record<string, unknown>;
  stack: { graph: DialogueGraph; next: string | undefined }[];
  node: DialogueNode | null;
  nodeId: string | null;
  steps: number;
  lastPortrait: PortraitView | null;
  heroine: string | null;
  bg: string | null;
}

function optsRecord(options?: DialogueOptions): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (options?.heroine !== undefined) out.heroine = options.heroine;
  if (options?.kind !== undefined) out.kind = options.kind;
  if (options?.slotCost !== undefined) out.slotCost = options.slotCost;
  if (options?.eventId !== undefined) out.eventId = options.eventId;
  if (options?.repeat !== undefined) out.repeat = options.repeat;
  if (options?.bg !== undefined) out.bg = options.bg;
  return out;
}

export class DialogueMachine {
  session: Session | null = null;
  view: DialogueView | null = null;

  constructor(private readonly host: DialogueHost) {}

  get active(): boolean {
    return this.session !== null;
  }

  get current(): DialogueSessionInfo | null {
    if (!this.session) return null;
    return { id: this.session.id, opts: { ...this.session.opts }, heroine: this.session.heroine };
  }

  snapshotSession(): { id: string; graphId: string; nodeId: string | null; opts: Record<string, unknown> } | null {
    const session = this.session;
    if (!session) return null;
    return { id: session.id, graphId: session.graph.id, nodeId: session.nodeId, opts: { ...session.opts } };
  }

  start(id: string, options?: DialogueOptions): Session | null {
    const graph = this.host.catalog.dialogues[id];
    if (!graph) {
      this.host.warn('dialogue not found: ' + id);
      return null;
    }
    return this.begin(graph, id, options);
  }

  startInline(lines: readonly InlineLine[], options?: DialogueOptions): Session | null {
    const nodes: Record<string, DialogueNode> = {};
    lines.forEach((line, index) => {
      const node: DialogueNode = {
        speaker: line.speaker || 'narrator',
        text: line.text,
        raw: true,
      };
      if (line.expr !== undefined) node.expr = line.expr;
      if (index + 1 < lines.length) node.next = 'n' + (index + 1);
      nodes['n' + index] = node;
    });
    const graph: DialogueGraph = { id: '_inline', start: 'n0', nodes };
    if (options?.heroine) graph.heroine = options.heroine;
    if (options?.bg) graph.bg = options.bg;
    return this.begin(graph, '_inline', options, true);
  }

  startNodes(nodes: Record<string, DialogueNode>, start: string, options?: DialogueOptions): Session | null {
    const graph: DialogueGraph = { id: '_nodes', start, nodes };
    if (options?.heroine) graph.heroine = options.heroine;
    return this.begin(graph, '_nodes', options, true);
  }

  private begin(graph: DialogueGraph, id: string, options?: DialogueOptions, inline = false): Session | null {
    if (this.session) {
      this.host.warn('dialogue "' + id + '" requested while "' + this.session.id + '" is running');
      return null;
    }
    this.session = {
      id,
      graph,
      opts: optsRecord(options),
      stack: [],
      node: null,
      nodeId: null,
      steps: 0,
      lastPortrait: null,
      heroine: options?.heroine || graph.heroine || null,
      bg: graph.bg || null,
    };
    if (!inline) this.host.state.seen[id] = (this.host.state.seen[id] || 0) + 1;
    this.enter(graph.start || 'start');
    return this.session;
  }

  advance(): void {
    const session = this.session;
    if (!session || !this.view || this.view.type !== 'line') return;
    const node = session.node;
    if (!node) return;
    if (typeof node.next === 'string') this.enter(node.next);
    else this.finish();
  }

  choose(index: number): void {
    const session = this.session;
    if (!session || !this.view || this.view.type !== 'choice') return;
    const option = this.view.choices.find((choice) => choice.index === index);
    if (!option || !option.enabled) return;
    const raw = session.node?.choices?.[index];
    if (!raw) return;
    this.host.runEffects(raw.effects, this.effectContext());
    if (raw.next) this.enter(raw.next);
    else this.finish();
  }

  resolveMinigame(tier: number): void {
    const session = this.session;
    if (!session || !this.view || this.view.type !== 'minigame') return;
    const clamped = Math.max(0, Math.min(2, Number(tier) || 0));
    this.host.state.flags['last_minigame_tier'] = clamped;
    const game = session.node?.minigame ?? '';
    const previousBest = Number(this.host.state.flag('best_' + game)) || 0;
    this.host.state.flags['best_' + game] = Math.max(previousBest, clamped);
    const node = session.node;
    const nextMap = node && typeof node.next === 'object' ? node.next : undefined;
    const target = nextMap?.[clamped] || nextMap?.[clamped - 1] || nextMap?.[0] || nextMap?.[1] || nextMap?.[2];
    if (target) this.enter(target);
    else this.finish();
  }

  private effectContext(): EffectContext {
    const session = this.session;
    const options = session?.opts ?? {};
    return {
      kind: typeof options.kind === 'string' ? options.kind : undefined,
      repeat: options.repeat === true,
      heroine: session?.heroine ?? null,
      dialogue: session?.id,
    };
  }

  private enter(nodeId: string): void {
    const session = this.session;
    if (!session) return;
    let guard = 0;
    let current = nodeId;
    for (;;) {
      if (++guard > 500) {
        this.host.warn('dialogue loop guard tripped in ' + session.id);
        this.finish();
        return;
      }
      const node = session.graph.nodes[current];
      if (!node) {
        this.host.warn('missing node "' + current + '" in ' + session.id);
        this.finish();
        return;
      }
      session.node = node;
      session.nodeId = current;

      if (node.branch) {
        let target = node.else;
        for (const branch of node.branch) {
          if (this.host.checkCondition(branch.cond)) {
            target = branch.next;
            break;
          }
        }
        if (!target) {
          this.finish();
          return;
        }
        current = target;
        continue;
      }
      if (node.call) {
        const sub = this.host.catalog.dialogues[node.call];
        if (!sub) {
          this.host.warn('call: dialogue not found ' + node.call);
          if (typeof node.next === 'string') {
            current = node.next;
            continue;
          }
          this.finish();
          return;
        }
        this.host.state.seen[node.call] = (this.host.state.seen[node.call] || 0) + 1;
        session.stack.push({ graph: session.graph, next: typeof node.next === 'string' ? node.next : undefined });
        session.graph = sub;
        current = sub.start || 'start';
        continue;
      }
      if (node.minigame) {
        this.host.runEffects(node.effects, this.effectContext());
        this.view = {
          type: 'minigame',
          game: node.minigame,
          params: node.params ?? {},
          nodeId: current,
        };
        this.host.emit('view', this.view);
        return;
      }
      if (node.choices) {
        this.host.runEffects(node.effects, this.effectContext());
        const list: DialogueChoiceView[] = [];
        node.choices.forEach((choice: DialogueChoice, index: number) => {
          const ok = this.host.checkCondition(choice.cond);
          if (!ok && !choice.lockedHint) return;
          list.push({
            index,
            text: this.text(choice, 'text', choice.text),
            enabled: ok,
            hint: ok ? null : this.host.catalog.localization.get((choice._k ?? '') + '.hint', choice.lockedHint),
          });
        });
        if (!list.some((choice) => choice.enabled)) {
          this.host.warn('no selectable choice in ' + session.id + '/' + current);
          const fallbackIndex = node.choices.findIndex((choice) => !choice.cond);
          if (fallbackIndex < 0) {
            this.finish();
            return;
          }
          const fallback = node.choices[fallbackIndex];
          if (fallback) {
            list.push({
              index: fallbackIndex,
              text: this.text(fallback, 'text', fallback.text),
              enabled: true,
              hint: null,
            });
          }
        }
        const view: DialogueView = {
          ...this.speakerView(node),
          type: 'choice',
          prompt: node.text !== undefined ? this.text(node, 'text', node.text) : null,
          choices: list,
        };
        this.view = view;
        this.host.emit('view', view);
        return;
      }
      if (node.text !== undefined) {
        this.host.runEffects(node.effects, this.effectContext());
        const view: DialogueView = {
          ...this.speakerView(node),
          type: 'line',
          text: this.text(node, 'text', node.text),
        };
        this.view = view;
        this.host.emit('view', view);
        return;
      }
      this.host.runEffects(node.effects, this.effectContext());
      if (node.end || typeof node.next !== 'string') {
        this.finish();
        return;
      }
      current = node.next;
    }
  }

  private text(
    node: { _k?: string; raw?: boolean; speaker?: string },
    field: string,
    fallback: string | undefined,
  ): string {
    const raw =
      field === 'text' && fallback === undefined
        ? ''
        : node.raw === true
          ? fallback ?? ''
          : this.host.catalog.localization.get((node._k ?? '') + '.' + field, fallback);
    return this.tokens(raw, node.speaker);
  }

  private tokens(text: string | undefined, speaker: string | undefined): string {
    const state = this.host.state;
    const session = this.session;
    const speakerId =
      speaker && this.host.catalog.characters[speaker] ? speaker : session ? session.heroine : null;
    return String(text ?? '').replace(/\{(\w+)\}/g, (match: string, token: string) => {
      switch (token) {
        case 'player':
          return state.playerName;
        case 'nick':
          return speakerId ? this.host.affection.nickname(speakerId) : state.playerName;
        case 'heroine':
          return speakerId
            ? this.host.catalog.t(this.host.catalog.characters[speakerId], 'name')
            : match;
        case 'day':
          return String(state.day);
        case 'money':
          return String(state.money);
        case 'weekday':
          return cap(state.weekday());
        case 'weather':
          return state.weather();
        default:
          return match;
      }
    });
  }

  private speakerView(node: DialogueNode): SpeakerView {
    const session = this.session;
    const speaker = node.speaker || 'narrator';
    let name = '';
    let portrait: PortraitView | null = null;
    if (this.host.catalog.characters[speaker]) {
      name = this.host.catalog.t(this.host.catalog.characters[speaker], 'name');
      portrait = { id: speaker, expr: node.expr || 'neutral', dim: false };
      if (session) session.lastPortrait = portrait;
    } else if (speaker === 'player') {
      name = this.host.state.playerName;
      if (session?.lastPortrait) portrait = { ...session.lastPortrait, dim: true };
    } else if (speaker.indexOf('npc:') === 0) {
      name = speaker.slice(4);
    }
    return {
      speaker,
      name,
      portrait,
      bg: node.bg || session?.bg || null,
      italic: speaker === 'narrator',
    };
  }

  private finish(): void {
    const session = this.session;
    if (!session) return;
    if (session.stack.length) {
      const previous = session.stack.pop();
      if (previous) {
        session.graph = previous.graph;
        if (previous.next) {
          this.enter(previous.next);
          return;
        }
      }
      this.finish();
      return;
    }
    const info: DialogueSessionInfo = { id: session.id, opts: session.opts, heroine: session.heroine };
    this.session = null;
    this.view = null;
    this.host.emit('end', info);
  }

  abort(): void {
    this.session = null;
    this.view = null;
  }
}
