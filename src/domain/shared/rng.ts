/**
 * Seeded Mulberry32 generator, ported bit-for-bit from `js/core/util.js`.
 *
 * The persisted contract is `state`: a single unsigned 32-bit integer. A zero or
 * absent seed normalises to 1, exactly like the legacy constructor.
 */
export class Mulberry32 {
  private s: number;

  constructor(seed?: number) {
    this.s = (seed === undefined ? 0 : seed) >>> 0 || 1;
  }

  /** Unsigned 32-bit state, as `RNG.s >>> 0` in the legacy save payload. */
  get state(): number {
    return this.s >>> 0;
  }

  set state(value: number) {
    this.s = value >>> 0;
  }

  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  pick<T>(arr: readonly T[]): T | undefined {
    return arr.length ? arr[this.int(arr.length)] : undefined;
  }

  weighted(map: Readonly<Record<string, number>>): string {
    const keys = Object.keys(map);
    const total = keys.reduce((sum, key) => sum + (map[key] ?? 0), 0);
    let r = this.next() * total;
    for (const key of keys) {
      r -= map[key] ?? 0;
      if (r <= 0) return key;
    }
    return keys[keys.length - 1] ?? '';
  }
}
