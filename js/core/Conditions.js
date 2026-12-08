/* ============================================================================
 * Conditions.js  —  tiny expression language used all over the JSON data
 *
 * A condition is:
 *   - a string           "aff.mira >= 20"
 *   - an array of those  (AND)  ["day >= 5", "weather == rain"]
 *   - {"any":[...]}  (OR)   {"all":[...]}   {"not": cond}
 *
 * Expression forms:   <path> <op> <value>      ops:  == != >= <= > <
 *                     <path> in a,b,c          <path> !in a,b,c
 *                     flag.name   /   !flag.name   (truthiness)
 *
 * Paths (resolved by GameState.resolve):
 *   day  slot (morning|afternoon|evening|night)  slotIndex (0-3)  weekday (mon..sun)
 *   weather (sunny|cloudy|rain)  money  loc (current map id)
 *   aff.<heroine>   stage.<heroine>   hearts.<heroine>   stat.<charm|intellect|fitness>
 *   flag.<name>     item.<itemId> (count)   ev.<eventId> (times completed)
 *   seen.<dialogueId> (times played)   talks.<heroine>   present.<heroine> (1 if with you now)
 *   affTotal  affMax  friendsCount (heroines at stage >= 2)  heartsTotal
 * The right-hand side may also be a path:  "aff.mira > aff.rin".
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;

  const ROOT_VARS = /^(day|slot|slotIndex|weekday|weather|money|loc|affTotal|affMax|friendsCount|heartsTotal)$/;
  const PATH_VARS = /^(aff|stage|hearts|stat|flag|item|ev|seen|talks|present|rel|rival|promise|rumor|memory|scar)(\.[\w-]+)+$/;
  const cache = Object.create(null);

  function coerce(tok) {
    tok = tok.trim();
    if (/^-?\d+(\.\d+)?$/.test(tok)) return { v: Number(tok) };
    if (tok === 'true') return { v: true };
    if (tok === 'false') return { v: false };
    if (PATH_VARS.test(tok)) return { path: tok };
    return { v: tok };
  }

  function parse(expr) {
    if (cache[expr]) return cache[expr];
    const s = String(expr).trim();
    let m = /^(.+?)\s+(!in|in)\s+(.+)$/.exec(s);
    let out;
    if (m) out = { lhs: m[1].trim(), op: m[2], rhs: m[3].split(',').map((x) => x.trim()) };
    else if ((m = /^(.+?)\s*(>=|<=|==|!=|>|<)\s*(.+)$/.exec(s))) out = { lhs: m[1].trim(), op: m[2], rhs: coerce(m[3]) };
    else if (s[0] === '!') out = { lhs: s.slice(1).trim(), op: '!', rhs: null };
    else out = { lhs: s, op: '?', rhs: null };
    return (cache[expr] = out);
  }

  /** Returns an error string, or null when the expression is syntactically valid. */
  function validate(expr) {
    if (typeof expr !== 'string') return 'condition is not a string: ' + JSON.stringify(expr);
    const p = parse(expr);
    if (!ROOT_VARS.test(p.lhs) && !PATH_VARS.test(p.lhs)) return 'unknown variable "' + p.lhs + '" in "' + expr + '"';
    if (p.op === 'in' || p.op === '!in') return p.rhs.length && p.rhs[0] ? null : 'empty list in "' + expr + '"';
    if (p.rhs && p.rhs.v === '') return 'missing value in "' + expr + '"';
    return null;
  }

  function eq(a, b) {
    if (typeof b === 'boolean') return !!a === b;
    if (typeof b === 'number') return Number(a || 0) === b;
    return String(a) === String(b);
  }

  function evalExpr(expr, ctx) {
    const p = parse(expr);
    const lv = ctx.resolve(p.lhs);
    switch (p.op) {
      case '?': return !!lv;
      case '!': return !lv;
      case 'in': return p.rhs.indexOf(String(lv)) >= 0;
      case '!in': return p.rhs.indexOf(String(lv)) < 0;
    }
    const rv = p.rhs.path ? ctx.resolve(p.rhs.path) : p.rhs.v;
    switch (p.op) {
      case '==': return eq(lv, rv);
      case '!=': return !eq(lv, rv);
      case '>=': return Number(lv || 0) >= Number(rv || 0);
      case '<=': return Number(lv || 0) <= Number(rv || 0);
      case '>': return Number(lv || 0) > Number(rv || 0);
      case '<': return Number(lv || 0) < Number(rv || 0);
    }
    return false;
  }

  function check(cond, ctx) {
    ctx = ctx || TS.GameState;
    if (cond === undefined || cond === null || cond === '' || cond === true) return true;
    if (cond === false) return false;
    if (typeof cond === 'string') return evalExpr(cond, ctx);
    if (Array.isArray(cond)) return cond.every((c) => check(c, ctx));
    if (cond.any) return cond.any.some((c) => check(c, ctx));
    if (cond.all) return cond.all.every((c) => check(c, ctx));
    if (cond.not !== undefined) return !check(cond.not, ctx);
    return true;
  }

  /** Walk a condition tree and return every leaf expression (used by the validator). */
  function leaves(cond, out) {
    out = out || [];
    if (cond === undefined || cond === null || typeof cond === 'boolean') return out;
    if (typeof cond === 'string') out.push(cond);
    else if (Array.isArray(cond)) cond.forEach((c) => leaves(c, out));
    else if (cond.any) cond.any.forEach((c) => leaves(c, out));
    else if (cond.all) cond.all.forEach((c) => leaves(c, out));
    else if (cond.not !== undefined) leaves(cond.not, out);
    return out;
  }

  TS.Conditions = { check, validate, parse, leaves, ROOT_VARS, PATH_VARS };
})(typeof window !== 'undefined' ? window : globalThis);
