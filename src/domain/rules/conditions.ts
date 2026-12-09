/**
 * Typed condition grammar, ported from `js/core/Conditions.js`.
 *
 * A condition is a string leaf, an array (AND), or an object with `any`/`all`/
 * `not`. Leaves are parsed into a discriminated AST; evaluation never uses
 * `eval`. The legacy coercion and permissiveness are preserved on purpose:
 * existing content must behave identically, while `validate` reports new
 * malformed input.
 */

export type ComparisonOperator = '==' | '!=' | '>=' | '<=' | '>' | '<';

export type ConditionOperand =
  | { readonly kind: 'literal'; readonly value: string | number | boolean }
  | { readonly kind: 'path'; readonly path: string };

export type ParsedCondition =
  | { readonly kind: 'truthy'; readonly lhs: string }
  | { readonly kind: 'negated'; readonly lhs: string }
  | { readonly kind: 'in'; readonly lhs: string; readonly list: readonly string[]; readonly negated: boolean }
  | {
      readonly kind: 'compare';
      readonly lhs: string;
      readonly op: ComparisonOperator;
      readonly rhs: ConditionOperand;
    };

export type ConditionTree =
  | string
  | boolean
  | null
  | undefined
  | readonly ConditionValue[]
  | { any?: ConditionValue; all?: ConditionValue; not?: ConditionValue };

export interface ConditionValue {
  readonly [key: string]: unknown;
}

export interface Resolver {
  resolve(path: string): unknown;
}

const ROOT_VARS = /^(day|slot|slotIndex|weekday|weather|money|loc|affTotal|affMax|friendsCount|heartsTotal)$/;
const PATH_VARS =
  /^(aff|stage|hearts|stat|flag|item|ev|seen|talks|present|rel|rival|promise|rumor|memory|scar)(\.[\w-]+)+$/;

const CACHE_LIMIT = 4096;
const cache = new Map<string, ParsedCondition>();

function coerce(token: string): ConditionOperand {
  const trimmed = token.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return { kind: 'literal', value: Number(trimmed) };
  if (trimmed === 'true') return { kind: 'literal', value: true };
  if (trimmed === 'false') return { kind: 'literal', value: false };
  if (PATH_VARS.test(trimmed)) return { kind: 'path', path: trimmed };
  return { kind: 'literal', value: trimmed };
}

export function parseCondition(expr: string): ParsedCondition {
  const cached = cache.get(expr);
  if (cached) return cached;
  const source = String(expr).trim();
  let parsed: ParsedCondition;
  let match = /^(.+?)\s+(!in|in)\s+(.+)$/.exec(source);
  if (match) {
    const list = (match[3] ?? '').split(',').map((entry) => entry.trim());
    parsed = { kind: 'in', lhs: (match[1] ?? '').trim(), list, negated: match[2] === '!in' };
  } else if ((match = /^(.+?)\s*(>=|<=|==|!=|>|<)\s*(.+)$/.exec(source))) {
    parsed = {
      kind: 'compare',
      lhs: (match[1] ?? '').trim(),
      op: (match[2] ?? '==') as ComparisonOperator,
      rhs: coerce(match[3] ?? ''),
    };
  } else if (source[0] === '!') {
    parsed = { kind: 'negated', lhs: source.slice(1).trim() };
  } else {
    parsed = { kind: 'truthy', lhs: source };
  }
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(expr, parsed);
  return parsed;
}

/** Returns an error string, or null when the expression is syntactically valid. */
export function validateCondition(expr: unknown): string | null {
  if (typeof expr !== 'string') return 'condition is not a string: ' + JSON.stringify(expr);
  const parsed = parseCondition(expr);
  if (!ROOT_VARS.test(parsed.lhs) && !PATH_VARS.test(parsed.lhs)) {
    return 'unknown variable "' + parsed.lhs + '" in "' + expr + '"';
  }
  if (parsed.kind === 'in') {
    return parsed.list.length && parsed.list[0] ? null : 'empty list in "' + expr + '"';
  }
  if (parsed.kind === 'compare' && parsed.rhs.kind === 'literal' && parsed.rhs.value === '') {
    return 'missing value in "' + expr + '"';
  }
  return null;
}

function eq(a: unknown, b: unknown): boolean {
  if (typeof b === 'boolean') return !!a === b;
  if (typeof b === 'number') return Number(a || 0) === b;
  return String(a) === String(b);
}

function evaluateLeaf(parsed: ParsedCondition, resolver: Resolver): boolean {
  const left = resolver.resolve(parsed.lhs);
  switch (parsed.kind) {
    case 'truthy':
      return !!left;
    case 'negated':
      return !left;
    case 'in': {
      const present = parsed.list.indexOf(String(left)) >= 0;
      return parsed.negated ? !present : present;
    }
    case 'compare': {
      const right = parsed.rhs.kind === 'path' ? resolver.resolve(parsed.rhs.path) : parsed.rhs.value;
      switch (parsed.op) {
        case '==':
          return eq(left, right);
        case '!=':
          return !eq(left, right);
        case '>=':
          return Number(left || 0) >= Number(right || 0);
        case '<=':
          return Number(left || 0) <= Number(right || 0);
        case '>':
          return Number(left || 0) > Number(right || 0);
        case '<':
          return Number(left || 0) < Number(right || 0);
      }
    }
  }
}

function isTree(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function checkCondition(condition: unknown, resolver: Resolver): boolean {
  if (condition === undefined || condition === null || condition === '' || condition === true) return true;
  if (condition === false) return false;
  if (typeof condition === 'string') return evaluateLeaf(parseCondition(condition), resolver);
  if (Array.isArray(condition)) return condition.every((entry) => checkCondition(entry, resolver));
  if (isTree(condition)) {
    if (condition.any) {
      if (!Array.isArray(condition.any)) throw new TypeError('condition.any is not an array');
      return condition.any.some((entry) => checkCondition(entry, resolver));
    }
    if (condition.all) {
      if (!Array.isArray(condition.all)) throw new TypeError('condition.all is not an array');
      return condition.all.every((entry) => checkCondition(entry, resolver));
    }
    if (condition.not !== undefined) return !checkCondition(condition.not, resolver);
  }
  return true;
}

/** Every leaf expression in a condition tree, in document order. */
export function conditionLeaves(condition: unknown, out: string[] = []): string[] {
  if (condition === undefined || condition === null || typeof condition === 'boolean') return out;
  if (typeof condition === 'string') {
    out.push(condition);
    return out;
  }
  if (Array.isArray(condition)) {
    for (const entry of condition) conditionLeaves(entry, out);
    return out;
  }
  if (isTree(condition)) {
    if (Array.isArray(condition.any)) for (const entry of condition.any) conditionLeaves(entry, out);
    if (Array.isArray(condition.all)) for (const entry of condition.all) conditionLeaves(entry, out);
    if (condition.not !== undefined) conditionLeaves(condition.not, out);
  }
  return out;
}

/** Validate an entire tree, returning the first error (or null). */
export function validateConditionTree(condition: unknown): string | null {
  if (condition === undefined || condition === null || typeof condition === 'boolean') return null;
  if (typeof condition === 'string') return validateCondition(condition);
  if (Array.isArray(condition)) {
    for (const entry of condition) {
      const error = validateConditionTree(entry);
      if (error) return error;
    }
    return null;
  }
  if (isTree(condition)) {
    for (const key of ['any', 'all'] as const) {
      const value = condition[key];
      if (value === undefined) continue;
      const error = validateConditionTree(value);
      if (error) return error;
    }
    if (condition.not !== undefined) return validateConditionTree(condition.not);
  }
  return null;
}
