// Re-export origin enforcement for the R01 boundary gate (R01.03).
//
// The layer matrix alone accepts `import { x } from './feature/index.ts'` even
// when that barrel re-exports a module the importer may not touch. This module
// follows the barrel's `export ... from` chain and reports the leak against the
// importing statement, so `export *` is not a way around the contract.
//
// Self-contained on purpose: file probing is delegated to the caller
// (`resolveFile`) so alias handling stays in tools/architecture/check.mjs.

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const MAX_CHAIN_DEPTH = 8;

function displayPath(absolutePath) {
  return path.relative(REPO_ROOT, absolutePath).replace(/\\/g, '/');
}

function layersOf(rules) {
  return rules.layers ?? [];
}

function collectReferences(sourceFile) {
  const records = [];
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      records.push({ node, specifier: node.moduleSpecifier.text });
      return;
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      records.push({ node, specifier: node.arguments[0].text });
      return;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return records;
}

function isBarrelFile(absolutePath) {
  return path.basename(absolutePath, path.extname(absolutePath)) === 'index';
}

/**
 * @param {object} input
 * @param {string} input.file absolute path of the importing file
 * @param {import('typescript').SourceFile} input.sourceFile parsed importing file
 * @param {string} input.fromLayer layer of the importing file
 * @param {object} input.rules parsed rules.json
 * @param {(specifier: string, fromFile: string) => {file: string|null, external?: boolean}} input.resolve
 * @param {(absolutePath: string) => string|null} input.layerOf
 */
export function originViolations({ file, sourceFile, fromLayer, rules, resolve, layerOf }) {
  const allowedTargets = rules.allowed?.[fromLayer] ?? [fromLayer];
  const known = new Set(layersOf(rules));
  const found = [];
  const reported = new Set();

  const positionOf = (node) => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));

  const record = (node, message, name) => {
    const { line, character } = positionOf(node);
    const key = `${line}:${character}:${message}`;
    if (reported.has(key)) return;
    reported.add(key);
    found.push({
      file: displayPath(file),
      line: line + 1,
      column: character + 1,
      rule: 'REEXPORT_ORIGIN',
      message,
      ...(name === undefined ? {} : { name }),
    });
  };

  const walk = (barrelPath, node, specifier, chain, depth) => {
    if (depth > MAX_CHAIN_DEPTH) return;
    const text = readFile(barrelPath);
    if (text === null) return;
    const barrelSource = ts.createSourceFile(barrelPath, text, ts.ScriptTarget.Latest, true);
    for (const statement of barrelSource.statements) {
      if (
        !ts.isExportDeclaration(statement) ||
        !statement.moduleSpecifier ||
        !ts.isStringLiteralLike(statement.moduleSpecifier)
      ) {
        continue;
      }
      const resolved = resolve(statement.moduleSpecifier.text, barrelPath);
      if (resolved.external || !resolved.file) continue;
      const originPath = resolved.file;
      if (chain.includes(originPath)) continue;
      const originLayer = layerOf(originPath);
      if (originLayer === null || !known.has(originLayer)) continue;
      if (!allowedTargets.includes(originLayer)) {
        record(
          node,
          `"${specifier}" reaches ${originLayer} module ${displayPath(originPath)} through ${displayPath(barrelPath)}; ${fromLayer} may not import ${originLayer}`,
          originLayer,
        );
        continue;
      }
      if (isBarrelFile(originPath)) {
        walk(originPath, node, specifier, [...chain, originPath], depth + 1);
      }
    }
  };

  for (const entry of collectReferences(sourceFile)) {
    const resolved = resolve(entry.specifier, file);
    if (resolved.external || !resolved.file) continue;
    const target = resolved.file;
    const targetLayer = layerOf(target);
    if (targetLayer === null || !known.has(targetLayer)) continue;
    if (!allowedTargets.includes(targetLayer)) continue; // LAYER_IMPORT already reports this edge
    if (!isBarrelFile(target)) continue;
    walk(target, entry.node, entry.specifier, [target], 0);
  }

  return found;
}

function readFile(absolutePath) {
  try {
    return fs.readFileSync(absolutePath, 'utf8');
  } catch {
    return null;
  }
}
