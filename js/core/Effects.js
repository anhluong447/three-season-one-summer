/* ============================================================================
 * Effects.js  —  string commands used in "effects": [...] lists in JSON
 *
 *   aff <heroine> <n>          change affection (n may be negative)
 *   tag <heroine> <tag> <n>    affection scaled by that heroine's tagWeights[tag]
 *   flag <name> [value]        set flag (default true)      unflag <name>
 *   inc <name> [n]             numeric counter flag
 *   give <item> [n]   take <item> [n]
 *   stat <charm|intellect|fitness> <n>
 *   money <n>
 *   time <slots>               advance the clock when the dialogue ends
 *   know <heroine> <item>      reveal how she feels about the item on the relationship page
 *   journal <key>              add data/journal.json entry
 *   goto <map> <spawn>         teleport the player when the dialogue ends
 *   ending <endingId>          finish the game when the dialogue ends
 *   toast <uiKey>   sfx <key>   bgm <key>
 *   fx <name>                  screen effect (fireworks); ignored when there is no screen
 * ========================================================================== */
(function (root) {
  'use strict';
  const TS = root.TS;

  const SPECS = {
    aff: [2, 2], tag: [3, 3], flag: [1, 2], unflag: [1, 1], inc: [1, 2], give: [1, 2], take: [1, 2],
    stat: [2, 2], money: [1, 1], time: [1, 1], journal: [1, 1], know: [2, 2], goto: [2, 2], ending: [1, 1],
    toast: [1, 1], sfx: [1, 1], bgm: [1, 1], fx: [1, 1],
    rel: [3, 3], relstate: [2, 2], scar: [2, 3], promise: [2, 3],
    rival: [2, 3], rumor: [2, 3], memory: [2, 2], repair: [2, 3],
  };
  const cache = Object.create(null);

  function parse(str) {
    if (cache[str]) return cache[str];
    if (typeof str !== 'string') throw new Error('effect must be a string: ' + JSON.stringify(str));
    const t = str.trim().split(/\s+/);
    const cmd = t.shift();
    const spec = SPECS[cmd];
    if (!spec) throw new Error('unknown effect command "' + cmd + '" in "' + str + '"');
    if (t.length < spec[0] || t.length > spec[1]) throw new Error('wrong argument count in "' + str + '"');
    const numeric = { aff: [1], tag: [2], inc: [1], give: [1], take: [1], stat: [1], money: [0], time: [0], rel: [2] };
    (numeric[cmd] || []).forEach((i) => { if (t[i] !== undefined && isNaN(Number(t[i]))) throw new Error('expected a number in "' + str + '"'); });
    return (cache[str] = { cmd, args: t });
  }

  function validate(str, Data) {
    let p;
    try { p = parse(str); } catch (e) { return e.message; }
    Data = Data || TS.Data;
    const a = p.args;
    switch (p.cmd) {
      case 'aff': if (!Data.characters[a[0]]) return 'unknown heroine "' + a[0] + '" in "' + str + '"'; break;
      case 'know': if (!Data.characters[a[0]]) return 'unknown heroine "' + a[0] + '" in "' + str + '"'; if (!Data.items[a[1]]) return 'unknown item "' + a[1] + '" in "' + str + '"'; break;
      case 'tag': if (!Data.characters[a[0]]) return 'unknown heroine "' + a[0] + '" in "' + str + '"'; break;
      case 'give': case 'take': if (!Data.items[a[0]]) return 'unknown item "' + a[0] + '" in "' + str + '"'; break;
      case 'stat': if (TS.GameState.STATS.indexOf(a[0]) < 0) return 'unknown stat "' + a[0] + '" in "' + str + '"'; break;
      case 'journal': if (!Data.journal[a[0]]) return 'unknown journal key "' + a[0] + '" in "' + str + '"'; break;
      case 'rel':
      case 'relstate':
      case 'scar':
      case 'rival':
        if (!Data.characters[a[0]]) return 'unknown heroine "' + a[0] + '" in "' + str + '"';
        break;
      case 'goto': {
        const m = Data.maps[a[0]];
        if (!m) return 'unknown map "' + a[0] + '" in "' + str + '"';
        if (!m.spawns || !m.spawns[a[1]]) return 'unknown spawn "' + a[1] + '" on map ' + a[0] + ' in "' + str + '"';
        break;
      }
      case 'ending': if (!Data.endings.some((e) => e.id === a[0])) return 'unknown ending "' + a[0] + '" in "' + str + '"'; break;
    }
    return null;
  }

  function exec(p, ctx) {
    const GS = TS.GameState, a = p.args;
    switch (p.cmd) {
      case 'aff': TS.Affection.add(a[0], Number(a[1]), ctx); break;
      case 'tag': TS.Affection.addTag(a[0], a[1], Number(a[2]), ctx); break;
      case 'flag': {
        let v = true;
        if (a[1] !== undefined) v = a[1] === 'true' ? true : a[1] === 'false' ? false : isNaN(Number(a[1])) ? a[1] : Number(a[1]);
        GS.setFlag(a[0], v); break;
      }
      case 'unflag': GS.clearFlag(a[0]); break;
      case 'inc': GS.incFlag(a[0], a[1] === undefined ? 1 : Number(a[1])); break;
      case 'give': GS.addItem(a[0], a[1] === undefined ? 1 : Number(a[1])); break;
      case 'take': GS.removeItem(a[0], a[1] === undefined ? 1 : Number(a[1])); break;
      case 'stat': GS.addStat(a[0], Number(a[1])); break;
      case 'money': GS.addMoney(Number(a[0])); break;
      case 'time': TS.Flow.pending.slots += Number(a[0]); break;
      case 'know': { const k = (GS.knowledge.gifts = GS.knowledge.gifts || {}); (k[a[0]] = k[a[0]] || {})[a[1]] = TS.Affection.giftLevel(a[0], a[1]); break; }
      case 'journal': {
        const j = TS.Data.journal[a[0]];
        if (j) GS.addJournal({ key: a[0], title: TS.Data.t(j, 'title'), text: TS.Data.t(j, 'text') });
        break;
      }
      case 'goto': TS.Flow.pending.goto = { map: a[0], spawn: a[1] }; break;
      case 'ending': TS.Flow.pending.ending = a[0]; break;
      case 'toast': GS.events.emit('toast', { kind: 'text', text: TS.T(a[0]) }); break;
      case 'sfx': if (TS.Audio) TS.Audio.sfx(a[0]); break;
      case 'bgm': if (TS.Audio) TS.Audio.bgm(a[0]); break;
      case 'fx': if (TS.FX && TS.FX[a[0]]) TS.FX[a[0]](); break;
      case 'rel': if (TS.RelationshipManager) TS.RelationshipManager.apply(a[0], { [a[1]]: Number(a[2]) }, ctx.cause || 'effect', ctx); break;
      case 'relstate': if (TS.RelationshipManager) TS.RelationshipManager.transition(a[0], a[1], ctx.cause || 'effect'); break;
      case 'scar': if (TS.RelationshipManager) TS.RelationshipManager.scar(a[0], a[1], Number(a[2]) || 1); break;
      case 'promise': if (TS.PromiseManager) TS.PromiseManager.handleCommand(a[0], a[1], a[2], ctx); break;
      case 'rival': {
        if (TS.RivalManager) {
          const r = TS.RivalManager.get(a[0]);
          if (a[1] === 'confrontation_win' || (a[1] === 'confrontation' && a[2] === 'win')) {
            TS.RivalManager.resolveConfrontation(a[0], 'win');
          } else if (a[1] === 'confrontation_loss' || (a[1] === 'confrontation' && a[2] === 'loss')) {
            TS.RivalManager.resolveConfrontation(a[0], 'loss');
          } else if (a[1] === 'influence') {
            r.influence = Math.max(0, Math.min(100, r.influence + Number(a[2])));
            if (r.influence < 35 && r.phase === 'threatening') {
              TS.RivalManager.setPhase(a[0], 'courting', 'counterplay_effect');
            }
          } else if (a[1] === 'phase') {
            TS.RivalManager.setPhase(a[0], a[2], ctx.cause || 'dialogue_effect');
          } else if (a[1] === 'intel') {
            TS.RivalManager.addIntel(a[0], a[2]);
          }
        }
        break;
      }
      case 'rumor': {
        if (TS.RumorManager) {
          if (a[0] === 'spawn') TS.RumorManager.spawn(a[1]);
          else if (a[0] === 'debunk') TS.RumorManager.debunk(a[1], a[2]);
          else if (a[0] === 'learn') TS.RumorManager.learnByPlayer(a[1]);
        }
        break;
      }
      case 'memory': {
        if (TS.MemoryManager && a[0] === 'record') TS.MemoryManager.record(a[1]);
        break;
      }
      case 'repair': {
        if (TS.MemoryManager) TS.MemoryManager.advanceRepair(a[0], a[1], a[2]);
        break;
      }
    }
  }

  /** Run a list of effect strings. A bad command logs a warning but never aborts the game. */
  function run(list, ctx) {
    if (!list) return;
    (Array.isArray(list) ? list : [list]).forEach((s) => {
      try { exec(parse(s), ctx || {}); } catch (e) { TS.warn('effect "' + s + '" failed: ' + e.message); }
    });
  }

  TS.Effects = { parse, validate, run };
})(typeof window !== 'undefined' ? window : globalThis);
