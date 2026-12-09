#!/usr/bin/env node
/* ============================================================================
 * check.mjs — the module-boundary gate for src/ (R01.03 + R01.04).
 *
 * Enforces, on the real resolved graph rather than on a directory listing:
 *   - the layer matrix (LAYER_IMPORT, ESCAPE_SOURCE_ROOT, INNER_EXTERNAL_IMPORT);
 *   - per-path forbidden imports from rules.json `forbiddenImports` (for
 *     example presentation -> application engine internals or save store),
 *     enforced on value imports, type-only imports, dynamic imports and
 *     re-export chains alike;
 *   - aliases from rules.json, so '@/...' and '@domain/...' resolve to files;
 *   - dynamic `import('...')`, `import type`, and `import('...').Type` edges, so
 *     none of them is a loophole around the matrix;
 *   - re-export chains through index barrels (REEXPORT_ORIGIN, see origins.mjs);
 *   - unresolved specifiers (UNRESOLVED_IMPORT);
 *   - platform globals and constructor escapes in the inner layers
 *     (FORBIDDEN_GLOBAL, FORBIDDEN_CONSTRUCT);
 *   - runtime import cycles between feature internals (RUNTIME_CYCLE).
 *
 * Only files under the given source root are analyzed. Exceptions live in
 * architecture-allowlist.json ({version, entries:[{rule, path, reason,
 * removalTask, name?, expiresWith?}]}); an entry that matches nothing is
 * reported as ALLOWLIST_STALE so the list cannot rot silently.
 *
 * Usage (from foundation/):
 *   node tools/architecture/check.mjs --source-root ../src
 *   node tools/architecture/check.mjs --source-root tests/fixtures/negative --json
 *   node tools/architecture/check.mjs --report ../reports/phase-a/r01/architecture.json
 *
 * Exit codes: 0 clean, 1 violations, 2 usage/config error.
 * ========================================================================== */

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { originViolations } from './origins.mjs';

const ARCH_DIR = import.meta.dirname;
const FOUNDATION_DIR = path.resolve(ARCH_DIR, '..', '..');
const REPO_ROOT = path.resolve(FOUNDATION_DIR, '..');
const DEFAULT_RULES = path.join(ARCH_DIR, 'rules.json');
const DEFAULT_ALLOWLIST = path.join(FOUNDATION_DIR, 'architecture-allowlist.json');
const RESOLVE_SUFFIXES = ['.ts', '.tsx', '.mts', '.cts'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx']);

function parseArgs(argv) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      args._.push(token);
      continue;
    }
    const [rawKey, inlineValue] = token.slice(2).split('=', 2);
    if (inlineValue !== undefined) {
      args[rawKey] = inlineValue;
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      args[rawKey] = next;
      index += 1;
    } else {
      args[rawKey] = true;
    }
  }
  return args;
}

function usage() {
  return [
    'usage: node tools/architecture/check.mjs [--source-root <dir>] [options]',
    '',
    '  --source-root <dir>  directory to analyze (default: <repo>/src)',
    '  --rules <file>       rules file (default: tools/architecture/rules.json)',
    '  --allowlist <file>   exception list, or "none" (default: architecture-allowlist.json)',
    '  --report <file>      write the JSON report here (relative to the current directory)',
    '  --json               print the report instead of the human summary',
    '  --quiet              print nothing unless something is wrong',
  ].join('\n');
}

function walkSources(directory) {
  if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) return [];
  const results = [];
  const stack = [directory];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (entry.name.endsWith('.d.ts')) continue;
      if (!SOURCE_EXTENSIONS.has(path.extname(entry.name))) continue;
      results.push(full);
    }
  }
  return results.sort();
}

function displayPath(absolutePath) {
  return path.relative(REPO_ROOT, absolutePath).replace(/\\/g, '/');
}

function globToRegExp(glob) {
  let out = '^';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === '*') {
      if (glob[index + 1] === '*') {
        index += 1;
        if (glob[index + 1] === '/') {
          index += 1;
          out += '(?:.*/)?';
        } else {
          out += '.*';
        }
      } else {
        out += '[^/]*';
      }
    } else if (char === '?') {
      out += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(char)) {
      out += `\\${char}`;
    } else {
      out += char;
    }
  }
  return new RegExp(`${out}$`);
}

const ALLOWLIST_FIELDS = ['rule', 'path', 'reason', 'removalTask'];

function loadAllowlist(allowlistPath) {
  if (!allowlistPath) return { entries: [], errors: [] };
  if (!fs.existsSync(allowlistPath)) {
    return { entries: [], errors: [`allowlist not found: ${displayPath(allowlistPath)}`] };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(allowlistPath, 'utf8'));
  } catch (error) {
    return { entries: [], errors: [`allowlist is not valid JSON: ${error.message}`] };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { entries: [], errors: ['allowlist must be a JSON object'] };
  }
  if (parsed.version !== 1) return { entries: [], errors: ['allowlist.version must be 1'] };
  if (!Array.isArray(parsed.entries)) return { entries: [], errors: ['allowlist.entries must be an array'] };

  const errors = [];
  parsed.entries.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`allowlist.entries[${index}] must be an object`);
      return;
    }
    for (const field of ALLOWLIST_FIELDS) {
      if (typeof entry[field] !== 'string' || entry[field].trim() === '') {
        errors.push(`allowlist.entries[${index}].${field} must be a non-empty string`);
      }
    }
    if (entry.name !== undefined && typeof entry.name !== 'string') {
      errors.push(`allowlist.entries[${index}].name must be a string when present`);
    }
    if (entry.expiresWith !== undefined && typeof entry.expiresWith !== 'string') {
      errors.push(`allowlist.entries[${index}].expiresWith must be a string when present`);
    }
  });
  return errors.length > 0 ? { entries: [], errors } : { entries: parsed.entries, errors: [] };
}

function matchesAllowlist(item, entry) {
  if (entry.rule !== item.rule && entry.rule !== '*') return false;
  if (entry.name !== undefined && entry.name !== item.name) return false;
  return globToRegExp(entry.path).test(item.file);
}

function readRules(rulesPath) {
  const parsed = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
  for (const field of ['layers', 'allowed', 'innerLayers', 'aliases']) {
    if (parsed[field] === undefined) throw new Error(`rules.${field} is required`);
  }
  return parsed;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.help === true) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }

  const rulesPath = typeof args.rules === 'string' ? path.resolve(args.rules) : DEFAULT_RULES;
  let rules;
  try {
    rules = readRules(rulesPath);
  } catch (error) {
    process.stderr.write(`architecture: cannot read rules: ${error.message}\n`);
    return 2;
  }

  const sourceRoot = path.resolve(
    typeof args['source-root'] === 'string' ? args['source-root'] : path.join(REPO_ROOT, rules.sourceDir),
  );
  if (!fs.existsSync(sourceRoot) || !fs.statSync(sourceRoot).isDirectory()) {
    process.stderr.write(`architecture: source root does not exist: ${sourceRoot}\n`);
    return 2;
  }

  // The shipped allowlist excuses exceptions in this repository's own tree. It
  // is not applied to another --source-root (fixtures, alternate trees): those
  // entries would match nothing and every run would report them as stale.
  const isProjectTree = path.resolve(sourceRoot) === path.resolve(REPO_ROOT, rules.sourceDir);
  const allowlistPath =
    args.allowlist === 'none'
      ? null
      : typeof args.allowlist === 'string'
        ? path.resolve(args.allowlist)
        : isProjectTree
          ? DEFAULT_ALLOWLIST
          : null;
  const allowlist = loadAllowlist(allowlistPath);
  if (allowlist.errors.length > 0) {
    for (const error of allowlist.errors) process.stderr.write(`architecture: allowlist: ${error}\n`);
    return 2;
  }

  const files = walkSources(sourceRoot);
  if (files.length === 0) {
    process.stderr.write(`architecture: no TypeScript sources under ${displayPath(sourceRoot)}\n`);
    return 2;
  }

  const layerSet = new Set(rules.layers);

  const layerOf = (absolutePath) => {
    const relative = path.relative(sourceRoot, absolutePath).replace(/\\/g, '/');
    if (relative.startsWith('../') || relative === '..') return null;
    const segments = relative.split('/');
    const first = segments[0] ?? '';
    if (segments.length > 1 && layerSet.has(first)) return first;
    if (segments.length === 1) return rules.rootLayer;
    return null;
  };

  const resolveFile = (base) => {
    const candidates = [base];
    if (/\.(m|c)?js$/.test(base)) {
      candidates.push(base.replace(/\.(m|c)?js$/, '.ts'));
      candidates.push(base.replace(/\.(m|c)?js$/, '.tsx'));
    }
    for (const suffix of RESOLVE_SUFFIXES) {
      candidates.push(`${base}${suffix}`);
      candidates.push(path.join(base, `index${suffix}`));
    }
    for (const candidate of candidates) {
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // keep probing
      }
    }
    return null;
  };

  const aliasEntries = Object.entries(rules.aliases).sort((left, right) => right[0].length - left[0].length);

  const resolve = (specifier, fromFile) => {
    if (specifier.startsWith('.') || specifier.startsWith('/')) {
      const base = specifier.startsWith('/')
        ? specifier
        : path.resolve(path.dirname(fromFile), specifier);
      return { file: resolveFile(base) };
    }
    for (const [alias, prefix] of aliasEntries) {
      if (specifier !== alias && !specifier.startsWith(`${alias}/`)) continue;
      const rest = specifier === alias ? '' : specifier.slice(alias.length + 1);
      return { file: resolveFile(path.join(sourceRoot, prefix, rest)) };
    }
    return { external: true, packageName: packageNameOf(specifier) };
  };

  const violations = [];
  const edges = [];
  const sources = new Map();

  const relativePathOf = (absolutePath) =>
    path.relative(sourceRoot, absolutePath).replace(/\\/g, '/');

  /** `from`/`to` are a layer name or a source-root-relative glob. */
  const matchesRuleSide = (spec, layer, relativePath) =>
    spec === layer || globToRegExp(spec).test(relativePath);

  const forbiddenImports = Array.isArray(rules.forbiddenImports) ? rules.forbiddenImports : [];

  const violation = (file, sourceFile, node, rule, message, name) => {
    const start = node ? node.getStart(sourceFile) : 0;
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(start);
    const item = { file: displayPath(file), line: line + 1, column: character + 1, rule, message };
    if (name !== undefined) item.name = name;
    return item;
  };

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    sources.set(file, sourceFile);
    const fromLayer = layerOf(file);
    if (fromLayer === null) continue;
    const allowed = rules.allowed[fromLayer] ?? [fromLayer];

    for (const record of collectReferences(sourceFile)) {
      const resolved = resolve(record.specifier, file);
      if (resolved.external === true) {
        edges.push({ from: displayPath(file), specifier: record.specifier, external: true, kind: record.kind, typeOnly: record.typeOnly });
        if (rules.innerLayers.includes(fromLayer)) {
          violations.push(
            violation(
              file,
              sourceFile,
              record.node,
              'INNER_EXTERNAL_IMPORT',
              `${fromLayer} may not depend on package "${resolved.packageName}"`,
            ),
          );
        }
        continue;
      }
      if (!resolved.file) {
        violations.push(
          violation(file, sourceFile, record.node, 'UNRESOLVED_IMPORT', `unresolved import "${record.specifier}"`),
        );
        continue;
      }
      const toLayer = layerOf(resolved.file);
      edges.push({
        from: displayPath(file),
        to: displayPath(resolved.file),
        specifier: record.specifier,
        kind: record.kind,
        typeOnly: record.typeOnly,
      });
      if (toLayer === null) {
        violations.push(
          violation(
            file,
            sourceFile,
            record.node,
            'ESCAPE_SOURCE_ROOT',
            `import escapes the source root: "${record.specifier}"`,
          ),
        );
        continue;
      }
      if (!allowed.includes(toLayer)) {
        const rule =
          record.kind === 'dynamic'
            ? 'DYNAMIC_IMPORT'
            : record.typeOnly
              ? 'TYPE_IMPORT'
              : 'LAYER_IMPORT';
        violations.push(
          violation(
            file,
            sourceFile,
            record.node,
            rule,
            `${fromLayer} may not import ${toLayer} ("${record.specifier}", ${record.kind}${record.typeOnly ? ', type-only' : ''})`,
          ),
        );
      }

      const fromPath = relativePathOf(file);
      const toPath = relativePathOf(resolved.file);
      for (const entry of forbiddenImports) {
        if (!matchesRuleSide(entry.from, fromLayer, fromPath)) continue;
        if (!matchesRuleSide(entry.to, toLayer, toPath)) continue;
        violations.push(
          violation(
            file,
            sourceFile,
            record.node,
            entry.rule,
            `${entry.message} ("${record.specifier}", ${record.kind}${record.typeOnly ? ', type-only' : ''})`,
          ),
        );
      }
    }

    violations.push(
      ...originViolations({ file, sourceFile, fromLayer, rules, resolve, layerOf }),
    );

    violations.push(...globalsIn(file, sourceFile, fromLayer, rules));
  }

  violations.push(...runtimeCycles(files, sources, layerOf, resolve));

  const kept = [];
  const suppressed = [];
  const usedEntries = new Set();
  for (const item of violations) {
    const match = allowlist.entries.find((entry) => matchesAllowlist(item, entry));
    if (match) {
      usedEntries.add(match);
      suppressed.push(item);
    } else {
      kept.push(item);
    }
  }
  for (const entry of allowlist.entries) {
    if (usedEntries.has(entry)) continue;
    kept.push({
      file: entry.path,
      line: 0,
      column: 0,
      rule: 'ALLOWLIST_STALE',
      message: `allowlist entry for ${entry.rule} matches nothing; remove it (${entry.reason}; removal: ${entry.removalTask})`,
    });
  }

  kept.sort(
    (left, right) =>
      left.file.localeCompare(right.file) ||
      left.line - right.line ||
      left.column - right.column ||
      left.rule.localeCompare(right.rule),
  );

  const report = {
    schemaVersion: 1,
    sourceRoot: displayPath(sourceRoot),
    rules: displayPath(rulesPath),
    allowlist: allowlistPath ? displayPath(allowlistPath) : null,
    files: files.map((file) => displayPath(file)),
    edgeCount: edges.length,
    edges,
    summary: {
      ok: kept.length === 0,
      violations: kept.length,
      suppressed: suppressed.length,
      byRule: countByRule(kept),
    },
    violations: kept,
  };

  if (typeof args.report === 'string') {
    const target = path.resolve(args.report);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`);
    if (args.quiet !== true) process.stdout.write(`report: ${target}\n`);
  }

  if (args.json === true) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (args.quiet !== true || kept.length > 0) {
    process.stdout.write(`Architecture check: ${report.sourceRoot}\n`);
    process.stdout.write(
      `  ${report.files.length} files, ${report.edgeCount} resolved imports, ${allowlist.entries.length} allowlist entries${suppressed.length > 0 ? `, ${suppressed.length} suppressed` : ''}\n`,
    );
    if (kept.length === 0) {
      process.stdout.write('  OK: layer matrix, re-export origins, globals and cycles are clean\n');
    } else {
      for (const item of kept) {
        process.stdout.write(`  [${item.rule}] ${item.file}:${item.line}:${item.column} ${item.message}\n`);
      }
    }
  }

  return kept.length === 0 ? 0 : 1;
}

function countByRule(items) {
  const counts = {};
  for (const item of items) counts[item.rule] = (counts[item.rule] ?? 0) + 1;
  return counts;
}

function packageNameOf(specifier) {
  if (specifier.startsWith('node:') || specifier.startsWith('data:')) return specifier;
  const segments = specifier.split('/');
  if (specifier.startsWith('@')) return segments.slice(0, 2).join('/');
  return segments[0] ?? specifier;
}

function isTypeOnlyImport(node) {
  if (node.importClause?.isTypeOnly === true) return true;
  const bindings = node.importClause?.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings) || bindings.elements.length === 0) return false;
  if (node.importClause?.name !== undefined) return false;
  return bindings.elements.every((element) => element.isTypeOnly);
}

function collectReferences(sourceFile) {
  const records = [];
  const add = (node, specifier, kind, typeOnly) => {
    records.push({ node, specifier, kind, typeOnly });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      add(node, node.moduleSpecifier.text, 'import', isTypeOnlyImport(node));
      return;
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      const typeOnly =
        node.isTypeOnly === true ||
        (node.exportClause !== undefined &&
          ts.isNamedExports(node.exportClause) &&
          node.exportClause.elements.length > 0 &&
          node.exportClause.elements.every((element) => element.isTypeOnly));
      add(node, node.moduleSpecifier.text, 'export', typeOnly);
      return;
    }
    if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      if (ts.isLiteralTypeNode(argument) && ts.isStringLiteralLike(argument.literal)) {
        add(node, argument.literal.text, 'import-type', true);
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      add(node, node.arguments[0].text, 'dynamic', false);
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return records;
}

function declaredNames(sourceFile) {
  const names = new Set();
  const addBinding = (name) => {
    if (ts.isIdentifier(name)) {
      names.add(name.text);
      return;
    }
    if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
      for (const element of name.elements) {
        if (ts.isBindingElement(element)) addBinding(element.name);
      }
    }
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && node.importClause) {
      if (node.importClause.name) names.add(node.importClause.name.text);
      const bindings = node.importClause.namedBindings;
      if (bindings) {
        if (ts.isNamespaceImport(bindings)) names.add(bindings.name.text);
        if (ts.isNamedImports(bindings)) {
          for (const element of bindings.elements) names.add(element.name.text);
        }
      }
    }
    if (ts.isVariableDeclaration(node)) addBinding(node.name);
    if (ts.isParameter(node)) addBinding(node.name);
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isEnumDeclaration(node)) &&
      node.name
    ) {
      names.add(node.name.text);
    }
    if (ts.isTypeParameterDeclaration(node)) names.add(node.name.text);
    if (ts.isCatchClause(node) && node.variableDeclaration) addBinding(node.variableDeclaration.name);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return names;
}

function globalsIn(file, sourceFile, layer, rules) {
  const banned = new Set(
    rules.innerLayers.includes(layer) ? rules.forbiddenGlobals : rules.universallyForbiddenGlobals,
  );
  const local = declaredNames(sourceFile);
  const found = [];
  const push = (node, rule, message, name) => {
    const start = node.getStart(sourceFile);
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(start);
    const item = { file: displayPath(file), line: line + 1, column: character + 1, rule, message };
    if (name !== undefined) item.name = name;
    found.push(item);
  };

  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const object = node.expression.text;
      const property = node.name.text;
      const composed = `${object}.${property}`;
      const bannedProperty = rules.forbiddenProperties.find(
        (entry) => entry.object === object && entry.property === property,
      );
      if (bannedProperty && banned.has(composed)) {
        push(
          node,
          'FORBIDDEN_GLOBAL',
          `${composed} is not allowed in ${layer}; inject the clock or random port`,
          composed,
        );
      }
      const namespace = rules.forbiddenNamespaceProperties.find(
        (entry) => entry.object === object && entry.property === property,
      );
      if (namespace) {
        push(
          node,
          'FORBIDDEN_CONSTRUCT',
          `${composed} is the legacy global namespace and must not be reintroduced`,
          composed,
        );
      }
    }

    if (ts.isIdentifier(node) && banned.has(node.text)) {
      const parent = node.parent;
      const isPropertyName = parent !== undefined && ts.isPropertyAccessExpression(parent) && parent.name === node;
      const isDeclaration =
        parent !== undefined &&
        (ts.isVariableDeclaration(parent) ||
          ts.isParameter(parent) ||
          ts.isPropertyAssignment(parent) ||
          ts.isPropertyDeclaration(parent) ||
          ts.isPropertySignature(parent) ||
          ts.isMethodDeclaration(parent) ||
          ts.isMethodSignature(parent) ||
          ts.isImportSpecifier(parent) ||
          ts.isExportSpecifier(parent) ||
          ts.isNamespaceImport(parent) ||
          ts.isImportClause(parent) ||
          ts.isBindingElement(parent) ||
          ts.isQualifiedName(parent) ||
          ts.isFunctionDeclaration(parent) ||
          ts.isClassDeclaration(parent) ||
          ts.isInterfaceDeclaration(parent) ||
          ts.isTypeAliasDeclaration(parent) ||
          ts.isEnumDeclaration(parent));
      const isPlatformCall =
        parent !== undefined &&
        (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
        parent.expression === node &&
        rules.forbiddenCalls !== undefined &&
        rules.forbiddenCalls.includes(node.text);
      if (isDeclaration || isPropertyName) {
        ts.forEachChild(node, visit);
        return;
      }
      if (!local.has(node.text)) {
        if (isPlatformCall) {
          push(node, 'FORBIDDEN_CONSTRUCT', `"${node.text}" is not allowed in ${layer}`, node.text);
        } else if (!insideTypePosition(node)) {
          push(
            node,
            'FORBIDDEN_GLOBAL',
            `${node.text} is a platform global and is not allowed in ${layer}; inject a port or move the code to an adapter`,
            node.text,
          );
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return found;
}

function insideTypePosition(node) {
  let current = node.parent;
  while (current !== undefined) {
    if (ts.isTypeNode(current) || ts.isTypeAliasDeclaration(current) || ts.isInterfaceDeclaration(current)) {
      return true;
    }
    if (ts.isSourceFile(current)) return false;
    current = current.parent;
  }
  return false;
}

function runtimeCycles(files, sources, layerOf, resolve) {
  const nodes = files.map((file) => path.resolve(file));
  const nodeSet = new Set(nodes);
  const adjacency = new Map(nodes.map((file) => [file, []]));
  for (const file of files) {
    const sourceFile = sources.get(file);
    for (const record of collectReferences(sourceFile)) {
      if (record.typeOnly) continue;
      const resolved = resolve(record.specifier, file);
      if (resolved.external === true || !resolved.file) continue;
      const target = path.resolve(resolved.file);
      if (!nodeSet.has(target)) continue;
      adjacency.get(path.resolve(file)).push({ target, node: record.node });
    }
  }

  const state = new Map();
  const stack = [];
  const reported = [];
  const seen = new Set();

  const visit = (file) => {
    state.set(file, 'visiting');
    stack.push(file);
    for (const edge of adjacency.get(file)) {
      const status = state.get(edge.target);
      if (status === 'visiting') {
        const startIndex = stack.indexOf(edge.target);
        const cycle = [...stack.slice(startIndex), edge.target];
        const key = cycle.join('>');
        if (seen.has(key)) continue;
        seen.add(key);
        const sourceFile = sources.get(file);
        const start = edge.node.getStart(sourceFile);
        const { line, character } = sourceFile.getLineAndCharacterOfPosition(start);
        reported.push({
          file: displayPath(file),
          line: line + 1,
          column: character + 1,
          rule: 'RUNTIME_CYCLE',
          message: `runtime import cycle: ${cycle.map((entry) => displayPath(entry)).join(' -> ')}`,
        });
      } else if (status === undefined) {
        visit(edge.target);
      }
    }
    stack.pop();
    state.set(file, 'done');
  };

  for (const file of nodes) if (state.get(file) === undefined) visit(file);
  return reported;
}

process.exitCode = main(process.argv.slice(2));
