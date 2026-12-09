/** Affection, hearts, stages and gift reactions (`js/core/AffectionManager.js`). */

import type { SocialHost } from '../game/host';
import type { EffectContext } from '../game/types';
import { sign } from '../shared/util';
import { clamp, fmt } from '../shared/util';

export type GiftLevel = 'love' | 'like' | 'neutral' | 'dislike';

export class AffectionService {
  constructor(private readonly host: SocialHost) {}

  private get state() {
    return this.host.state;
  }

  thresholds(): readonly number[] {
    return this.host.catalog.config.stageThresholds ?? [0, 30, 65];
  }

  value(heroine: string): number {
    return this.state.affection[heroine] || 0;
  }

  stage(heroine: string): number {
    const value = this.value(heroine);
    const thresholds = this.thresholds();
    return value >= (thresholds[2] ?? 65) ? 3 : value >= (thresholds[1] ?? 30) ? 2 : 1;
  }

  /** 0..5 in half-heart steps (for example 3.5). */
  hearts(heroine: string): number {
    return Math.floor((this.value(heroine) / 20) * 2) / 2;
  }

  stageName(heroine: string): string {
    const character = this.host.catalog.characters[heroine];
    if (!character) return 'Stage ' + this.stage(heroine);
    const index = this.stage(heroine) - 1;
    return this.host.catalog.localization.get(
      (character._k ?? 'char.' + heroine) + '.stage.' + index,
      character.stageNames?.[index] ?? 'Stage ' + (index + 1),
    );
  }

  nickname(heroine: string): string {
    const character = this.host.catalog.characters[heroine];
    if (!character?.nicknames) return this.state.playerName;
    const index = this.stage(heroine) - 1;
    const raw = this.host.catalog.localization.get(
      (character._k ?? 'char.' + heroine) + '.nick.' + index,
      character.nicknames[index] ?? this.state.playerName,
    );
    return fmt(raw, { player: this.state.playerName });
  }

  add(heroine: string, delta: number, ctx?: EffectContext): number {
    if (!this.host.catalog.characters[heroine]) {
      this.host.warn('aff: unknown heroine ' + heroine);
      return 0;
    }
    let value = Number(delta) || 0;
    if (ctx?.kind === 'talk' && ctx.repeat && value > 0) value = Math.floor(value * 0.5);
    const before = this.value(heroine);
    const stageBefore = this.stage(heroine);
    this.state.affection[heroine] = clamp(before + value, 0, 100);
    const applied = this.state.affection[heroine]! - before;
    if (applied !== 0) {
      this.host.emit('affection', {
        heroine,
        delta: applied,
        before,
        after: this.state.affection[heroine],
        stageBefore,
        stageAfter: this.stage(heroine),
      });
    }
    return applied;
  }

  addTag(heroine: string, tag: string, base: number, ctx?: EffectContext): number {
    const character = this.host.catalog.characters[heroine];
    if (!character) {
      this.host.warn('tag: unknown heroine ' + heroine);
      return 0;
    }
    const weights = character.tagWeights ?? {};
    const weight = weights[tag] !== undefined ? weights[tag] : 1;
    const amount = Number(base) || 0;
    let delta = Math.round(amount * (weight ?? 1));
    if (delta === 0 && amount !== 0 && weight !== 0) delta = sign(amount * (weight ?? 1));
    return this.add(heroine, delta, ctx);
  }

  giftLevel(heroine: string, itemId: string): GiftLevel {
    const character = this.host.catalog.characters[heroine];
    const item = this.host.catalog.items[itemId];
    if (!character || !item) return 'neutral';
    if ((character.likes ?? []).indexOf(itemId) >= 0) return 'love';
    if ((character.dislikes ?? []).indexOf(itemId) >= 0) return 'dislike';
    const tags = item.tags ?? [];
    if ((character.dislikeTags ?? []).some((tag) => tags.indexOf(tag) >= 0)) return 'dislike';
    if ((character.likeTags ?? []).some((tag) => tags.indexOf(tag) >= 0)) return 'like';
    return 'neutral';
  }

  giftDelta(level: GiftLevel): number {
    return (this.host.catalog.config.giftDeltas ?? { love: 8, like: 4, neutral: 1, dislike: -4 })[level] || 0;
  }
}
