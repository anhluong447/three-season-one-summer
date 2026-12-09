#!/usr/bin/env node
/* ============================================================================
 * lint.mjs — code-hygiene gate that the boundary analyzer does not express.
 *
 * The analyzer in tools/architecture owns layers, imports and platform globals.
 * This gate owns type-safety hygiene for the new source tree:
 *   - no explicit `any`;
 *   - no `as any` and no `as unknown as X` double assertion;
 *   - no @ts-ignore / @ts-nocheck;
 *   - no `debugger`.
 *
 * Usage (from foundation/): node tools/lint.mjs [--project <dir>] [--json]
 * Exit codes: 0 clean, 1 violations, 2 usage/config error.
 * ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const FOUNDATION_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(FOUNDATION_DIR, '..');
const RULES_FILE = path.join(FOUNDATION_DIR, 'tools', 'architecture', 'rules.json');

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx']);

function walkSources(directory) {
  const results = [];
  const stack = [directory];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return [];
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!entry.isFile() || entry.name.endsWith('.d.ts')) continue;
      if (!SOURCE_EXTENSIONS.has(path.extname(entry.name))) continue;
      results.push(full);
    }
  }
  return results.sort();
}

function parseArgs(argv) {
  const args = { project: REPO_ROOT, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--json') args.json = true;
    else if (token === '--project') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error('--project needs a value');
      args.project = path.resolve(value);
      index += 1;
    } else if (token === '--help' || token === '-h') {
      args.help = true;
    } else throw new Error(`unknown option ${token}`);
  }
  return args;
}

function loadSrcDir(projectDir) {
  const rules = JSON.parse(fs.readFileSync(RULES_FILE, 'utf8'));
  return path.resolve(projectDir, rules.sourceDir);
}

function displayPath(projectDir, absolutePath) {
  return path.relative(projectDir, absolutePath).split(path.sep).join('/');
}

function lintFile(projectDir, absolutePath) {
  const text = fs.readFileSync(absolutePath, 'utf8');
  const kind = absolutePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(absolutePath, text, ts.ScriptTarget.Latest, true, kind);
  const file = displayPath(projectDir, absolutePath);
  const violations = [];

  const report = (node, rule, message) => {
    const start = node.getStart(sourceFile);
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(start);
    violations.push({ rule, file, line: line + 1, column: character + 1, message });
  };

  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      report(node, 'NO-EXPLICIT-ANY', 'explicit `any` is not allowed; use a real type or `unknown`');
    }
    if (ts.isAsExpression(node)) {
      if (node.type.kind === ts.SyntaxKind.AnyKeyword) {
        report(node, 'UNSAFE-CAST', 'cast to `any` is not allowed');
      }
      if (ts.isAsExpression(node.expression) && node.expression.type.kind === ts.SyntaxKind.UnknownKeyword) {
        report(node, 'UNSAFE-CAST', 'double assertion through `unknown` is not allowed; validate and narrow');
      }
    }
    if (ts.isDebuggerStatement(node)) {
      report(node, 'NO-DEBUGGER', '`debugger` must not be committed');
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  const directive = /@ts-(ignore|nocheck)\b/g;
  let match;
  while ((match = directive.exec(text)) !== null) {
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(match.index);
    violations.push({
      rule: 'NO-TS-IGNORE',
      file,
      line: line + 1,
      column: character + 1,
      message: `\`@ts-${match[1]}\` is not allowed; fix the type instead`,
    });
  }

  return violations;
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\nusage: node tools/lint.mjs [--project <dir>] [--json]\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write('usage: node tools/lint.mjs [--project <dir>] [--json]\n');
    return 0;
  }

  let srcDir;
  try {
    srcDir = loadSrcDir(args.project);
  } catch (error) {
    process.stderr.write(`lint failed to load rules: ${error.message}\n`);
    return 2;
  }
  const files = walkSources(srcDir);
  if (files.length === 0) {
    process.stderr.write(`lint: no TypeScript sources under ${displayPath(args.project, srcDir)}\n`);
    return 2;
  }

  const violations = files.flatMap((file) => lintFile(args.project, file));
  violations.sort(
    (left, right) =>
      left.file.localeCompare(right.file) || left.line - right.line || left.column - right.column,
  );

  if (args.json) {
    process.stdout.write(
      `${JSON.stringify(
        { ok: violations.length === 0, sourceRoot: displayPath(args.project, srcDir), files: files.length, violations },
        null,
        2,
      )}\n`,
    );
  } else {
    console.log(`Lint: ${displayPath(args.project, srcDir)} (${files.length} files)`);
    if (violations.length === 0) {
      console.log('  OK: no explicit any, unsafe casts, ts-ignore or debugger');
    } else {
      for (const item of violations) {
        console.log(`  ${item.rule} ${item.file}:${item.line}:${item.column} ${item.message}`);
      }
    }
  }
  return violations.length === 0 ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
