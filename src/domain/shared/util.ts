/** Small pure helpers shared by the migrated domain, mirroring `TS.util`. */

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * JSON round-trip clone, identical to the legacy `TS.util.deepClone`: it drops
 * `undefined` properties and turns sparse array holes into `null`.
 */
export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function isObj(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Replace `{token}` placeholders; unknown tokens are left untouched. */
export function fmt(str: string, vars: Readonly<Record<string, string | number>>): string {
  return String(str).replace(/\{(\w+)\}/g, (match: string, key: string) =>
    vars[key] !== undefined ? String(vars[key]) : match,
  );
}

export function cap(str: string): string {
  return str ? str[0]?.toUpperCase() + str.slice(1) : str;
}

/** `Math.sign` without the -0/NaN edge cases the legacy code never sees. */
export function sign(value: number): number {
  return value > 0 ? 1 : value < 0 ? -1 : 0;
}

/** FNV-1a 32-bit hash used for deterministic traces (not content hashing). */
export function fnv1a(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Canonical JSON with recursively sorted object keys. */
export function stableStringify(value: unknown): string {
  const norm = (input: unknown): unknown => {
    if (input === null || typeof input !== 'object') return input;
    if (Array.isArray(input)) return input.map(norm);
    const out: Record<string, unknown> = {};
    const record = input as Record<string, unknown>;
    for (const key of Object.keys(record).sort()) out[key] = norm(record[key]);
    return out;
  };
  return JSON.stringify(norm(value));
}
