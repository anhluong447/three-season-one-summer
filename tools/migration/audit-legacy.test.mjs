import assert from 'node:assert/strict';
import test from 'node:test';
import { byteSpans, parseLegacy, verifyRecordRoundTrip } from './extract-legacy.mjs';

const bundle = json => `<script>\r\n/* data.bundle.js */\r\nwindow.TS_DATA = ${json};\r\n</script>`;
const parse = body => parseLegacy(Buffer.from(`<!doctype html><html><head></head><body>${body}</body></html>`), 'fixture');

test('HTML raw-text parsing preserves script and Unicode byte spans in document order', () => {
  const script = '<script>\r\n/* js/main.js */\r\n<!-- <script>\r\n"</script>"\r\n-->\r\n</SCRIPT >';
  const raw = '{"text":"Tiếng Việt: mưa ☔ 🌧 { } \\u003c/script>","rows":[2,1]}';
  const parsed = parse(`<!-- 🏖 <script>ignored</script> --><style>.x{background:red}</style>${script}${bundle(`{"b.json":${raw},"a.json":{"z":1,"a":2}}`)}`);
  const bytes = Buffer.from(parsed.html);
  const span = byteSpans(parsed.html, [...parsed.scripts, ...parsed.records]);
  const [, data] = parsed.scripts;
  assert.equal(parsed.scripts[0].path, 'js/main.js');
  assert.equal(parsed.scripts[0].code, '<!-- <script>\r\n"</script>"\r\n-->\r\n');
  assert.equal(bytes.subarray(...span(parsed.scripts[0])).toString(), script);
  assert.equal(bytes.subarray(...span({ start: data.bodyStart, end: data.bodyEnd })).toString(), data.raw);
  assert.equal(bytes.subarray(...span(parsed.records[0])).toString(), raw);
  assert.equal(parsed.data['b.json'].text, 'Tiếng Việt: mưa ☔ 🌧 { } </script>');
  assert.deepEqual(Object.keys(parsed.data), ['b.json', 'a.json']);
  assert.deepEqual(Object.keys(parsed.data['a.json']), ['z', 'a']);
  assert.equal(verifyRecordRoundTrip(parsed), true);
});

test('an inert or external lookalike cannot stand in for the data assignment', () => {
  const tagged = bundle('{"a.json":0}');
  assert.throws(() => parse(`<template>${tagged}</template><textarea>${tagged}</textarea>`), /no active inline/);
  const external = tagged.replace('<script>', '<script src="missing.js">');
  const parsed = parse(`<template>${tagged}</template>${external}${bundle('{"a.json":1}')}`);
  assert.deepEqual(parsed.scripts.map(s => s.role), ['inert', 'external', 'data']);
  assert.equal(parsed.data['a.json'], 1);
});

test('rejects HTML script termination and executable lookalikes instead of interpreting them', () => {
  assert.throws(() => parse(bundle('{"a.json":"</script>"}')), /expected only/);
  assert.throws(() => parse(bundle('{"a.json": location.href}')), /invalid JSON/);
  assert.throws(() => parse(bundle('{"a.json": 1}; window.untrusted = 2')), /invalid JSON/);
  assert.throws(() => parse(bundle('{"a.json": 1}') + bundle('{"b.json": 2}')), /duplicate data\.bundle/);
});

test('rejects broken UTF-8, duplicate decoded keys, and dangerous or colliding paths', () => {
  assert.throws(() => parseLegacy(Buffer.from([0xC3, 0x28]), 'fixture'), /invalid UTF-8/);
  assert.throws(() => parse(bundle('{"a.json":{"x":0,"\\u0078":1}}')), /duplicate key "x"/);
  assert.throws(() => parse(bundle('{"a.json":{"__proto__":{}}}')), /__proto__/);
  assert.throws(() => parse(bundle('{"a.json":0,"A.json":1}')), /duplicate path/);
  for (const path of ['../a.json', 'js/../a.json', 'C:/a.json', 'a\\b.json', '/a.json', 'con.json']) {
    assert.throws(() => parse(bundle(JSON.stringify({ [path]: 0 }))), /unsafe \.json path/);
  }
  assert.throws(() => parse('<script>/* ../evil.js */\nthrow 1;</script>' + bundle('{}')), /unsafe \.js path/);
  const module = '<script>/* js/core/Test.js */\nthrow 1;</script>';
  assert.throws(() => parse(module + module.replace('Test.js', 'test.js') + bundle('{}')), /duplicate path/);
});

test('rejects excessive nesting without rewriting raw data records', () => {
  const nested = '['.repeat(130) + '0' + ']'.repeat(130);
  assert.throws(() => parse(bundle(`{"a.json":${nested}}`)), /JSON nesting exceeds/);
  assert.throws(() => parse(bundle('{"a.json":1e400}')), /non-finite JSON number/);
});
