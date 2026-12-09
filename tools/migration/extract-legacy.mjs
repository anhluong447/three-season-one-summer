import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'parse5';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const MAX_HTML = 16 * 1024 * 1024;
const MAX_JSON = 4 * 1024 * 1024;
const MAX_DEPTH = 128;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const marker = /^[\t\r\n ]*\/\* ([^\r\n]+?) \*\//;
const assignment = /^[\t\r\n ]*window\.TS_DATA[\t\r\n ]*=[\t\r\n ]*/;
const jsonSpace = /[\t\r\n ]*/y;

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const lf = text => text.replace(/\r\n?/g, '\n');

export function decodeUtf8(bytes, label) {
  try {
    return decoder.decode(bytes);
  } catch (cause) {
    throw new Error(`${label}: invalid UTF-8`, { cause });
  }
}

export function portablePath(path, suffix, seen, label) {
  if (typeof path !== 'string' || !path.endsWith(suffix) || path.length > 240 ||
      path.split('/').some(part => !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(part) ||
        part.endsWith('.') || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part))) {
    throw new Error(`${label}: unsafe ${suffix} path ${JSON.stringify(path)}`);
  }
  const key = path.toLowerCase();
  if (seen.has(key)) throw new Error(`${label}: duplicate path ${JSON.stringify(path)}`);
  seen.add(key);
}

// JSON.parse is the grammar check. Walk the validated tokens once to see keys before
// JS object construction can hide a duplicate, and to locate the exact top-level values.
export function parseStrictJson(text, label, captureRecords = false) {
  if (Buffer.byteLength(text) > MAX_JSON) throw new Error(`${label}: JSON exceeds ${MAX_JSON} bytes`);
  let value;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    throw new Error(`${label}: invalid JSON: ${cause.message}`, { cause });
  }
  let i = 0;
  const records = [];
  const skip = () => {
    jsonSpace.lastIndex = i;
    i += jsonSpace.exec(text)[0].length;
  };
  function string() {
    const start = i++;
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++;
    return start;
  }
  function scan(depth) {
    if (depth > MAX_DEPTH) throw new Error(`${label}: JSON nesting exceeds ${MAX_DEPTH}`);
    const type = text[i];
    if (type === '"') {
      string();
    } else if (type === '{' || type === '[') {
      const object = type === '{';
      const end = object ? '}' : ']';
      const keys = object ? new Set() : null;
      i++;
      skip();
      while (text[i] !== end) {
        let key;
        if (object) {
          const at = string();
          key = JSON.parse(text.slice(at, i));
          if (keys.has(key)) throw new Error(`${label}: duplicate key ${JSON.stringify(key)} at offset ${at}`);
          // Unlike JSON.parse, the browser's object literal gives this key special prototype semantics.
          if (key === '__proto__') throw new Error(`${label}: __proto__ key at offset ${at}`);
          keys.add(key);
          skip();
          i++;
          skip();
        }
        const start = i;
        scan(depth + 1);
        if (object && depth === 0 && captureRecords) records.push({ path: key, start, end: i });
        skip();
        if (text[i] === end) break;
        i++;
        skip();
      }
      i++;
    } else {
      const start = i++;
      while (i < text.length && !',]}\t\r\n '.includes(text[i])) i++;
      if ((type === '-' || type >= '0' && type <= '9') && !Number.isFinite(Number(text.slice(start, i)))) {
        throw new Error(`${label}: non-finite JSON number at offset ${start}`);
      }
    }
  }
  skip();
  scan(0);
  return { value, records };
}

export function readLegacy(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > MAX_HTML) throw new Error(`${path}: expected an HTML file up to ${MAX_HTML} bytes`);
  return parseLegacy(readFileSync(path), path);
}

// Offsets are zero-based UTF-16 indices into `html`, start inclusive/end exclusive.
// Read `raw` for the exact tag body or `code` for the payload after a bundle marker.
export function parseLegacy(bytes, label = 'HTML') {
  if (bytes.byteLength > MAX_HTML) throw new Error(`${label}: HTML exceeds ${MAX_HTML} bytes`);
  const html = decodeUtf8(bytes, label);
  if (html.includes('\0')) throw new Error(`${label}: unexpected NUL in HTML`);
  const errors = [];
  const document = parse(html, {
    sourceCodeLocationInfo: true,
    onParseError: ({ code, startLine, startCol }) => errors.push({ code, line: startLine, column: startCol }),
  });
  const scripts = [];
  const styles = [];
  const comments = [];
  const markupReferences = [];
  const spans = location => ({ start: location.startOffset, end: location.endOffset, line: location.startLine });
  function visit(node, inert = false) {
    const loc = node.sourceCodeLocation;
    if (loc && node.nodeName === '#comment') {
      comments.push({ ...spans(loc), text: node.data });
    } else if (loc && loc.startTag) {
      const attributes = Object.fromEntries(node.attrs.map(({ prefix, name, value }) => [prefix ? `${prefix}:${name}` : name, value]));
      for (const [name, value] of Object.entries(attributes)) {
        if (['src', 'srcset', 'href', 'xlink:href', 'poster', 'data', 'srcdoc', 'style'].includes(name)) {
          markupReferences.push({ line: loc.startLine, tag: node.tagName, name, value, inert });
        }
      }
      if (node.tagName === 'script' || node.tagName === 'style') {
        const bodyStart = loc.startTag.endOffset;
        const bodyEnd = loc.endTag?.startOffset ?? loc.endOffset;
        const raw = html.slice(bodyStart, bodyEnd);
        const block = { ...spans(loc), bodyStart, bodyEnd, raw, attributes, closed: Boolean(loc.endTag) };
        if (node.tagName === 'style') styles.push(block);
        else {
          let role = 'inline';
          if (inert || node.namespaceURI !== HTML_NS) role = 'inert';
          else if (Object.hasOwn(attributes, 'src')) role = 'external';
          else if (attributes.type && !/^(?:module|(?:text|application)\/(?:java|ecma)script)$/i.test(attributes.type.trim())) role = 'inert';
          scripts.push({ ...block, role, code: raw, path: null });
        }
      }
    }
    for (const child of node.childNodes ?? []) visit(child, inert);
    // Template contents are located and reported, never treated as executable scripts.
    for (const child of node.content?.childNodes ?? []) visit(child, true);
  }
  visit(document);
  scripts.sort((a, b) => a.start - b.start);
  styles.sort((a, b) => a.start - b.start);
  comments.sort((a, b) => a.start - b.start);

  const modulePaths = new Set();
  let bundle;
  for (const script of scripts) {
    if (script.role !== 'inline') continue;
    const at = `${label}:${script.line}`;
    if (!script.closed) throw new Error(`${at}: unclosed inline script`);
    const header = marker.exec(script.raw);
    if (!header) continue;
    const name = header[1];
    const codeOffset = header[0].length + (/^(?:\r\n|\r|\n)/.exec(script.raw.slice(header[0].length))?.[0].length ?? 0);
    if (name === 'data.bundle.js') {
      if (bundle) throw new Error(`${at}: duplicate data.bundle.js block`);
      if (Object.keys(script.attributes).length) throw new Error(`${at}: expected a plain inline data script`);
      const code = script.raw.slice(codeOffset);
      const prefix = assignment.exec(code);
      const trimmed = code.replace(/[\t\r\n ]+$/, '');
      if (!prefix || !trimmed.endsWith(';')) throw new Error(`${at}: expected only window.TS_DATA = <JSON>;`);
      const jsonStart = script.bodyStart + codeOffset + prefix[0].length;
      const jsonEnd = script.bodyStart + codeOffset + trimmed.length - 1;
      const json = html.slice(jsonStart, jsonEnd);
      const { value, records } = parseStrictJson(json, at, true);
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${at}: TS_DATA must be a JSON object`);
      const paths = new Set();
      for (const record of records) {
        portablePath(record.path, '.json', paths, at);
        record.start += jsonStart;
        record.end += jsonStart;
      }
      bundle = { data: value, records, jsonStart, jsonEnd };
      script.role = 'data';
    } else if (name.endsWith('.js')) {
      portablePath(name, '.js', modulePaths, at);
      if (!/^(?:js|vendor)\//.test(name)) throw new Error(`${at}: script path outside js/ or vendor/: ${name}`);
      script.role = 'module';
    } else continue;
    script.path = name;
    script.code = script.raw.slice(codeOffset);
  }
  if (!bundle) throw new Error(`${label}: no active inline data.bundle.js block`);
  return { html, scripts, styles, comments, markupReferences, errors, ...bundle };
}

export function byteSpans(html, spans) {
  const offsets = [...new Set(spans.flatMap(s => [s.start, s.end, s.bodyStart, s.bodyEnd]).filter(n => n !== undefined))].sort((a, b) => a - b);
  const byteOffsets = new Map();
  let last = 0;
  let bytes = 0;
  for (const offset of offsets) {
    bytes += Buffer.byteLength(html.slice(last, offset));
    byteOffsets.set(offset, bytes);
    last = offset;
  }
  return span => [byteOffsets.get(span.start), byteOffsets.get(span.end)];
}

export function verifyRecordRoundTrip({ html, data, records }) {
  const rebuilt = new Map();
  for (const { path, start, end } of records) {
    const raw = html.slice(start, end); // exact lexical value, never rewritten by JSON.stringify
    const individual = JSON.parse(raw);
    if (!isDeepStrictEqual(individual, data[path])) throw new Error(`${path}: split JSON value changed`);
    rebuilt.set(path, raw);
  }
  const reassembled = `{${Array.from(rebuilt, ([path, raw]) => `${JSON.stringify(path)}:${raw}`).join(',')}}`;
  const loaded = JSON.parse(reassembled);
  if (!isDeepStrictEqual(loaded, data) || !isDeepStrictEqual([...rebuilt.keys()], Object.keys(data)) ||
      !isDeepStrictEqual(Object.keys(loaded).sort(), Object.keys(data).sort())) {
    throw new Error('Record round trip changed a value, the stored path order, or the sorted loader order');
  }
  return true;
}
