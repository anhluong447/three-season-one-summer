/**
 * Effect opcodes, ported from `js/core/Effects.js`.
 *
 * Parsing yields a typed `{ cmd, args }` record; execution dispatches through
 * the game host. No string is ever evaluated as code, and a malformed effect
 * warns without aborting the surrounding dialogue or event.
 */

import type { ContentCatalog } from '../content/types';
import type { GameHost } from '../game/host';
import type { EffectContext } from '../game/types';
import { clamp, isObj } from '../shared/util';
import { STAT_NAMES } from '../session/state';

export type EffectCommand =
  | 'aff'
  | 'tag'
  | 'flag'
  | 'unflag'
  | 'inc'
  | 'give'
  | 'take'
  | 'stat'
  | 'money'
  | 'time'
  | 'journal'
  | 'know'
  | 'goto'
  | 'ending'
  | 'toast'
  | 'sfx'
  | 'bgm'
  | 'fx'
  | 'rel'
  | 'relstate'
  | 'scar'
  | 'promise'
  | 'rival'
  | 'rumor'
  | 'memory'
  | 'repair';

export interface ParsedEffect {
  readonly cmd: EffectCommand;
  readonly args: readonly string[];
}

const SPECS: Readonly<Record<EffectCommand, readonly [number, number]>> = {
  aff: [2, 2],
  tag: [3, 3],
  flag: [1, 2],
  unflag: [1, 1],
  inc: [1, 2],
  give: [1, 2],
  take: [1, 2],
  stat: [2, 2],
  money: [1, 1],
  time: [1, 1],
  journal: [1, 1],
  know: [2, 2],
  goto: [2, 2],
  ending: [1, 1],
  toast: [1, 1],
  sfx: [1, 1],
  bgm: [1, 1],
  fx: [1, 1],
  rel: [3, 3],
  relstate: [2, 2],
  scar: [2, 3],
  promise: [2, 3],
  rival: [2, 3],
  rumor: [2, 3],
  memory: [2, 2],
  repair: [2, 3],
};

const NUMERIC_ARGS: Readonly<Partial<Record<EffectCommand, readonly number[]>>> = {
  aff: [1],
  tag: [2],
  inc: [1],
  give: [1],
  take: [1],
  stat: [1],
  money: [0],
  time: [0],
  rel: [2],
};

const CACHE_LIMIT = 4096;
const cache = new Map<string, ParsedEffect>();

export function parseEffect(source: string): ParsedEffect {
  const cached = cache.get(source);
  if (cached) return cached;
  if (typeof source !== 'string') throw new Error('effect must be a string: ' + JSON.stringify(source));
  const tokens = source.trim().split(/\s+/);
  const cmd = tokens.shift();
  if (!cmd || !Object.hasOwn(SPECS, cmd)) {
    throw new Error('unknown effect command "' + String(cmd) + '" in "' + source + '"');
  }
  const spec = SPECS[cmd as EffectCommand];
  if (tokens.length < spec[0] || tokens.length > spec[1]) {
    throw new Error('wrong argument count in "' + source + '"');
  }
  for (const index of NUMERIC_ARGS[cmd as EffectCommand] ?? []) {
    const token = tokens[index];
    if (token !== undefined && Number.isNaN(Number(token))) {
      throw new Error('expected a number in "' + source + '"');
    }
  }
  const parsed: ParsedEffect = { cmd: cmd as EffectCommand, args: tokens };
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(source, parsed);
  return parsed;
}

export function validateEffect(source: unknown, catalog: ContentCatalog): string | null {
  if (typeof source !== 'string') return 'effect is not a string: ' + JSON.stringify(source);
  let parsed: ParsedEffect;
  try {
    parsed = parseEffect(source);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const args = parsed.args;
  switch (parsed.cmd) {
    case 'aff':
      if (!catalog.characters[args[0] ?? '']) return 'unknown heroine "' + args[0] + '" in "' + source + '"';
      break;
    case 'know':
      if (!catalog.characters[args[0] ?? '']) return 'unknown heroine "' + args[0] + '" in "' + source + '"';
      if (!catalog.items[args[1] ?? '']) return 'unknown item "' + args[1] + '" in "' + source + '"';
      break;
    case 'tag':
      if (!catalog.characters[args[0] ?? '']) return 'unknown heroine "' + args[0] + '" in "' + source + '"';
      break;
    case 'give':
    case 'take':
      if (!catalog.items[args[0] ?? '']) return 'unknown item "' + args[0] + '" in "' + source + '"';
      break;
    case 'stat':
      if ((STAT_NAMES as readonly string[]).indexOf(args[0] ?? '') < 0) {
        return 'unknown stat "' + args[0] + '" in "' + source + '"';
      }
      break;
    case 'journal':
      if (!catalog.journal[args[0] ?? '']) return 'unknown journal key "' + args[0] + '" in "' + source + '"';
      break;
    case 'rel':
    case 'relstate':
    case 'scar':
    case 'rival':
      if (!catalog.characters[args[0] ?? '']) return 'unknown heroine "' + args[0] + '" in "' + source + '"';
      break;
    case 'goto': {
      const map = catalog.maps[args[0] ?? ''];
      if (!map) return 'unknown map "' + args[0] + '" in "' + source + '"';
      if (!map.spawns?.[args[1] ?? '']) {
        return 'unknown spawn "' + args[1] + '" on map ' + args[0] + ' in "' + source + '"';
      }
      break;
    }
    case 'ending':
      if (!catalog.endings.some((ending) => ending.id === args[0])) {
        return 'unknown ending "' + args[0] + '" in "' + source + '"';
      }
      break;
  }
  return null;
}

function flagValue(token: string | undefined): boolean | number | string {
  if (token === undefined) return true;
  if (token === 'true') return true;
  if (token === 'false') return false;
  if (Number.isNaN(Number(token))) return token;
  return Number(token);
}

export class EffectRunner {
  constructor(private readonly host: GameHost) {}

  private get state() {
    return this.host.state;
  }

  run(list: readonly string[] | string | undefined, ctx?: EffectContext): void {
    if (!list) return;
    const effects = Array.isArray(list) ? list : [list];
    for (const source of effects) {
      try {
        this.execute(parseEffect(source), ctx ?? {});
      } catch (error) {
        this.host.warn('effect "' + source + '" failed: ' + (error instanceof Error ? error.message : String(error)));
      }
    }
  }

  private execute(effect: ParsedEffect, ctx: EffectContext): void {
    const args = effect.args;
    switch (effect.cmd) {
      case 'aff':
        this.host.affection.add(args[0] ?? '', Number(args[1]), ctx);
        break;
      case 'tag':
        this.host.affection.addTag(args[0] ?? '', args[1] ?? '', Number(args[2]), ctx);
        break;
      case 'flag':
        this.host.setFlag(args[0] ?? '', flagValue(args[1]));
        break;
      case 'unflag':
        this.host.clearFlag(args[0] ?? '');
        break;
      case 'inc':
        this.host.incFlag(args[0] ?? '', args[1] === undefined ? 1 : Number(args[1]));
        break;
      case 'give':
        this.host.addItem(args[0] ?? '', args[1] === undefined ? 1 : Number(args[1]));
        break;
      case 'take':
        this.host.removeItem(args[0] ?? '', args[1] === undefined ? 1 : Number(args[1]));
        break;
      case 'stat':
        this.host.addStat(args[0] ?? '', Number(args[1]));
        break;
      case 'money':
        this.host.addMoney(Number(args[0]));
        break;
      case 'time':
        this.host.pending.slots += Number(args[0]);
        break;
      case 'know': {
        const gifts = (this.state.knowledge.gifts = this.state.knowledge.gifts || {});
        const heroine = args[0] ?? '';
        const known = isObj(gifts[heroine]) ? gifts[heroine] : (gifts[heroine] = {});
        known[args[1] ?? ''] = this.host.affection.giftLevel(heroine, args[1] ?? '');
        break;
      }
      case 'journal': {
        const entry = this.host.catalog.journal[args[0] ?? ''];
        if (entry) {
          this.host.addJournal({
            key: args[0] ?? null,
            title: this.host.catalog.t(entry, 'title'),
            text: this.host.catalog.t(entry, 'text'),
          });
        }
        break;
      }
      case 'goto':
        this.host.pending.goto = { map: args[0] ?? '', spawn: args[1] ?? '' };
        break;
      case 'ending':
        this.host.pending.ending = args[0] ?? null;
        break;
      case 'toast':
        this.host.emit('toast', {
          kind: 'text',
          text: this.host.catalog.localization.get(args[0] ?? ''),
        });
        break;
      case 'sfx':
        this.host.cue({ type: 'audio.sfx', key: args[0] });
        break;
      case 'bgm':
        this.host.cue({ type: 'audio.bgm', key: args[0] });
        break;
      case 'fx':
        this.host.cue({ type: 'fx', name: args[0] });
        break;
      case 'rel':
        this.host.relationship.apply(
          args[0] ?? '',
          { [args[1] ?? '']: Number(args[2]) },
          ctx.cause || 'effect',
          ctx,
        );
        break;
      case 'relstate':
        this.host.relationship.transition(args[0] ?? '', args[1] ?? '', ctx.cause || 'effect');
        break;
      case 'scar':
        this.host.relationship.scar(args[0] ?? '', args[1] ?? '', Number(args[2]) || 1);
        break;
      case 'promise':
        this.host.promise.handleCommand(args[0] ?? '', args[1] ?? '', args[2], ctx);
        break;
      case 'rival': {
        const rival = this.host.rival.get(args[0] ?? '');
        const action = args[1];
        if (action === 'confrontation_win' || (action === 'confrontation' && args[2] === 'win')) {
          this.host.rival.resolveConfrontation(args[0] ?? '', 'win');
        } else if (action === 'confrontation_loss' || (action === 'confrontation' && args[2] === 'loss')) {
          this.host.rival.resolveConfrontation(args[0] ?? '', 'loss');
        } else if (action === 'influence') {
          rival.influence = clamp(rival.influence + Number(args[2]), 0, 100);
          if (rival.influence < 35 && rival.phase === 'threatening') {
            this.host.rival.setPhase(args[0] ?? '', 'courting', 'counterplay_effect');
          }
        } else if (action === 'phase') {
          this.host.rival.setPhase(args[0] ?? '', args[2] ?? '', ctx.cause || 'dialogue_effect');
        } else if (action === 'intel') {
          this.host.rival.addIntel(args[0] ?? '', args[2] ?? '');
        }
        break;
      }
      case 'rumor':
        if (args[0] === 'spawn') this.host.rumor.spawn(args[1] ?? '');
        else if (args[0] === 'debunk') this.host.rumor.debunk(args[1] ?? '', args[2]);
        else if (args[0] === 'learn') this.host.rumor.learnByPlayer(args[1] ?? '');
        break;
      case 'memory':
        if (args[0] === 'record') this.host.memory.record(args[1] ?? '');
        break;
      case 'repair':
        this.host.memory.advanceRepair(args[0] ?? '', args[1] ?? '', args[2]);
        break;
    }
  }
}
