import { describe, expect, it } from 'vitest';
import { Mulberry32 } from '@domain/shared/rng';
import { createLegacy } from './support/parity';

const SEEDS = [0, 1, 42, 123456, 0x7fffffff, 0x80000000, 0xffffffff, 0x100000000, -1];

describe('R02.02 Mulberry32 parity', () => {
  it('matches the oracle for 200 draws across seeds and boundaries', () => {
    const legacy = createLegacy();
    for (const seed of SEEDS) {
      const legacyRng = new legacy.TS.RNG(seed);
      const rng = new Mulberry32(seed);
      expect(rng.state).toBe(legacyRng.s >>> 0);
      for (let draw = 0; draw < 200; draw++) {
        expect(rng.next()).toBe(legacyRng.next());
      }
      expect(rng.state).toBe(legacyRng.s >>> 0);
      legacyRng.s = 0;
      rng.state = 0;
      expect(rng.next()).toBe(legacyRng.next());
    }
    legacy.dispose();
  });

  it('matches int, pick and weighted decisions', () => {
    const legacy = createLegacy();
    for (const seed of SEEDS) {
      const legacyRng = new legacy.TS.RNG(seed);
      const rng = new Mulberry32(seed);
      const weights = { sunny: 0.5, cloudy: 0.28, rain: 0.22 };
      for (let draw = 0; draw < 60; draw++) {
        expect(rng.int(7)).toBe(legacyRng.int(7));
        expect(rng.pick(['a', 'b', 'c'])).toBe(legacyRng.pick(['a', 'b', 'c']));
        expect(rng.weighted(weights)).toBe(legacyRng.weighted(weights));
      }
    }
    legacy.dispose();
  });
});
