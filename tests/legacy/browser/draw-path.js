'use strict';

/*
 * Observed render path for the R00.04 browser oracle.
 *
 * `rendererSummary` used to infer the effective path from settings, a WebGL
 * probe and `TS.R3D.available()`. That is a prediction: a 3D draw can still
 * throw at run time and the game then draws with the first-person canvas or the
 * flat canvas. This module records the renderer that actually completed each
 * world frame.
 *
 * installDrawProbe() is self-contained: the oracle serialises it with
 * Function.prototype.toString() and evaluates it inside the page, so it must
 * not reference anything outside its own body. summarizeDrawProbe() and
 * summarizeRenderer() run in Node.
 */

function installDrawProbe(root) {
  if (!root || !root.TS) return { ok: false, reason: 'window.TS is missing' };
  if (root.__tsDrawProbe) return { ok: true, reused: true };

  var TS = root.TS;
  var W = TS.World;
  var probe = {
    schemaVersion: 1,
    installedAt: Date.now(),
    frames: 0,
    paths: {},
    renderers: {},
    transitions: [],
    fallbackEvents: [],
    frameErrors: [],
    last: null,
  };
  root.__tsDrawProbe = probe;

  var RENDERERS = [
    { name: '3d', api: TS.R3D },
    { name: 'hd-2d', api: TS.R25 },
    { name: 'first-person-canvas', api: TS.RFP },
  ];
  for (var i = 0; i < RENDERERS.length; i++) {
    (function (r) {
      var st = { calls: 0, ok: 0, errors: 0, lastError: null, present: !!(r.api && typeof r.api.draw === 'function') };
      probe.renderers[r.name] = st;
      if (!st.present) return;
      var original = r.api.draw;
      r.api.draw = function () {
        st.calls++;
        try {
          var out = original.apply(this, arguments);
          st.ok++;
          return out;
        } catch (e) {
          st.errors++;
          st.lastError = String((e && e.message) || e);
          probe.fallbackEvents.push({ frame: probe.frames, renderer: r.name, error: st.lastError, at: Date.now() });
          if (probe.fallbackEvents.length > 40) probe.fallbackEvents.shift();
          throw e;
        }
      };
    })(RENDERERS[i]);
  }

  if (!W || typeof W.draw !== 'function') return { ok: false, reason: 'TS.World.draw is missing' };

  var worldDraw = W.draw;
  var previous = null;
  W.draw = function () {
    probe.frames++;
    var frame = probe.frames;
    var before = {};
    var name;
    for (name in probe.renderers) before[name] = { ok: probe.renderers[name].ok, errors: probe.renderers[name].errors };
    var gfxBefore = (TS.Audio && TS.Audio.settings && TS.Audio.settings.gfx) || null;
    var hd2dBefore = TS.Audio && TS.Audio.settings ? TS.Audio.settings.hd2d : undefined;
    var thrown = null;
    try {
      return worldDraw.apply(this, arguments);
    } catch (e) {
      thrown = String((e && e.message) || e);
      probe.frameErrors.push({ frame: frame, error: thrown, at: Date.now() });
      if (probe.frameErrors.length > 20) probe.frameErrors.shift();
      throw e;
    } finally {
      var path = null;
      var via = null;
      var errored = [];
      for (name in probe.renderers) {
        if (probe.renderers[name].errors > before[name].errors) errored.push(name);
      }
      for (var k = 0; k < RENDERERS.length; k++) {
        name = RENDERERS[k].name;
        if (probe.renderers[name].ok > before[name].ok) { path = name; via = 'renderer-completed'; break; }
      }
      var hasMap = !!(this && this.map);
      if (!path) {
        // A renderer that raised was caught by World.draw, which then painted
        // its own canvas map. No renderer at all means the flat path as well;
        // without a map the frame is the idle backdrop.
        path = errored.length ? 'flat-canvas' : (hasMap ? 'flat-canvas' : 'blank');
        via = errored.length ? 'renderer-exception' : (hasMap ? 'flat-selected' : 'no-map');
      }
      probe.paths[path] = (probe.paths[path] || 0) + 1;
      probe.last = {
        frame: frame,
        path: path,
        via: via,
        errored: errored,
        frameError: thrown,
        gfx: gfxBefore,
        hd2d: hd2dBefore,
        map: (this && this.map && (this.map.id || this.map.name)) || null,
        at: Date.now(),
      };
      if (path !== previous) {
        probe.transitions.push({ frame: frame, from: previous, to: path, via: via, errored: errored });
        if (probe.transitions.length > 40) probe.transitions.shift();
        previous = path;
      }
    }
  };

  return { ok: true, installed: true, renderers: Object.keys(probe.renderers) };
}

var PATH_PRIORITY = ['3d', 'first-person-canvas', 'hd-2d', 'flat-canvas', 'blank'];

/** Turn the page-side counters into a deterministic observation record. */
function summarizeDrawProbe(probe) {
  if (!probe || typeof probe !== 'object') return null;
  var paths = probe.paths || {};
  var frames = Number(probe.frames) || 0;
  var entries = Object.keys(paths).map(function (name) { return [name, Number(paths[name]) || 0]; });
  entries.sort(function (a, b) {
    if (b[1] !== a[1]) return b[1] - a[1];
    return PATH_PRIORITY.indexOf(a[0]) - PATH_PRIORITY.indexOf(b[0]);
  });
  var primary = entries.length ? entries[0][0] : null;
  var transitions = Array.isArray(probe.transitions) ? probe.transitions : [];
  var saw3d = (Number(paths['3d']) || 0) > 0;
  var fellBack = transitions.some(function (t) { return t.from === '3d' && t.to !== '3d'; })
    || transitions.some(function (t) { return t.via === 'renderer-exception'; })
    || !!(probe.fallbackEvents && probe.fallbackEvents.length);
  var rendererErrors = {};
  var renderers = probe.renderers || {};
  Object.keys(renderers).forEach(function (name) {
    rendererErrors[name] = {
      present: !!renderers[name].present,
      calls: Number(renderers[name].calls) || 0,
      errors: Number(renderers[name].errors) || 0,
      lastError: renderers[name].lastError || null,
    };
  });
  return {
    observed: frames > 0,
    installedAt: probe.installedAt || null,
    frames: frames,
    paths: paths,
    primary: primary,
    firstPath: transitions.length ? transitions[0].to : null,
    transitions: transitions,
    fallbackEvents: probe.fallbackEvents || [],
    frameErrors: probe.frameErrors || [],
    rendererErrors: rendererErrors,
    saw3d: saw3d,
    fellBack: fellBack,
    last: probe.last || null,
  };
}

/**
 * Combine observations made before and after a page reload. Each page load has
 * its own probe; the oracle must not discard the frames drawn before the reload
 * that exercises Continue.
 */
function mergeDrawProbes(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  var paths = {};
  [a, b].forEach(function (p) {
    Object.keys(p.paths || {}).forEach(function (name) {
      paths[name] = (paths[name] || 0) + Number(p.paths[name] || 0);
    });
  });
  var rendererNames = {};
  [a, b].forEach(function (p) {
    Object.keys(p.rendererErrors || {}).forEach(function (name) { rendererNames[name] = true; });
  });
  var rendererErrors = {};
  Object.keys(rendererNames).forEach(function (name) {
    var x = (a.rendererErrors && a.rendererErrors[name]) || {};
    var y = (b.rendererErrors && b.rendererErrors[name]) || {};
    rendererErrors[name] = {
      present: !!(x.present || y.present),
      calls: (Number(x.calls) || 0) + (Number(y.calls) || 0),
      errors: (Number(x.errors) || 0) + (Number(y.errors) || 0),
      lastError: y.lastError || x.lastError || null,
    };
  });
  var transitions = [];
  var offset = 0;
  [a, b].forEach(function (p) {
    (p.transitions || []).forEach(function (t) {
      transitions.push(Object.assign({}, t, { frame: (Number(t.frame) || 0) + offset }));
    });
    offset += Number(p.frames) || 0;
  });
  if (transitions.length > 40) transitions = transitions.slice(transitions.length - 40);
  var frames = (Number(a.frames) || 0) + (Number(b.frames) || 0);
  var merged = summarizeDrawProbe({
    installedAt: a.installedAt || b.installedAt || null,
    frames: frames,
    paths: paths,
    renderers: Object.keys(rendererErrors).reduce(function (acc, name) {
      acc[name] = rendererErrors[name];
      return acc;
    }, {}),
    transitions: transitions,
    fallbackEvents: (a.fallbackEvents || []).concat(b.fallbackEvents || []).slice(-40),
    frameErrors: (a.frameErrors || []).concat(b.frameErrors || []).slice(-20),
    last: b.last || a.last || null,
  });
  return merged;
}

var EFFECTIVE_PATH = {
  '3d': '3d-first-person',
  'first-person-canvas': 'first-person-canvas',
  'hd-2d': 'hd-2d',
  'flat-canvas': 'flat-canvas',
  blank: 'blank',
};

/**
 * Describe the renderer using the observed path. No effective path is claimed
 * when nothing was observed; the configured/support flags stay separate so a
 * prediction cannot be read as evidence.
 */
function summarizeRenderer(env, drawPath) {
  if (!env) return null;
  var settings = env.settings || {};
  var configured = (settings.gfx || 'unknown') + '/' + (settings.view || 'unknown');
  var observation = drawPath || (env.drawPath || null);
  var observed = !!(observation && observation.observed);
  return {
    configured: configured,
    effective: observed ? (EFFECTIVE_PATH[observation.primary] || observation.primary) : 'unobserved',
    evidence: observed ? 'observed' : 'unobserved',
    actualPath: observed ? observation.primary : null,
    drawFrames: observation ? observation.frames : 0,
    drawPaths: observation ? observation.paths : {},
    fellBack: observation ? !!observation.fellBack : false,
    rendererErrors: observation ? observation.rendererErrors : null,
    transitions: observation ? observation.transitions : [],
    webgl: env.webgl,
    webgl2: env.webgl2,
    webglInfo: env.webglInfo || null,
    webgl2Info: env.webgl2Info || null,
    threeAvailable: env.threeAvailable,
  };
}

module.exports = { installDrawProbe, summarizeDrawProbe, summarizeRenderer, mergeDrawProbes };
