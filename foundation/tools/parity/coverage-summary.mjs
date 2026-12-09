#!/usr/bin/env node
/*
 * Normalize Vitest's v8 JSON summary into the A.1.05 evidence file.
 * Input:  foundation/../reports/phase-a1/parity/coverage/coverage-summary.json
 * Output: reports/phase-a1/parity/coverage-summary.json (repo-relative paths)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FOUNDATION = path.resolve(HERE, '..', '..');
const REPO = path.resolve(FOUNDATION, '..');
const RAW = path.join(REPO, 'reports', 'phase-a1', 'parity', 'coverage', 'coverage-summary.json');
const OUT = path.join(REPO, 'reports', 'phase-a1', 'parity', 'coverage-summary.json');

if (!fs.existsSync(RAW)) {
  console.error(`missing ${path.relative(REPO, RAW)}; run: npm run test:coverage`);
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(RAW, 'utf8'));
const relative = (file) => path.relative(REPO, path.resolve(file)).split(path.sep).join('/');
const metrics = (entry) => ({
  statements: entry.statements.pct,
  branches: entry.branches.pct,
  functions: entry.functions.pct,
  lines: entry.lines.pct,
});

const files = {};
for (const [file, entry] of Object.entries(raw)) {
  if (file === 'total') continue;
  const key = relative(file);
  if (!key.startsWith('src/')) continue;
  files[key] = {
    ...metrics(entry),
    statementCount: entry.statements.total,
    coveredStatements: entry.statements.covered,
  };
}

const total = metrics(raw.total ?? raw['total'] ?? { statements: { pct: 0 }, branches: { pct: 0 }, functions: { pct: 0 }, lines: { pct: 0 } });
const report = {
  schemaVersion: 1,
  milestone: 'A1.05',
  generatedAt: new Date().toISOString(),
  provider: '@vitest/coverage-v8 5.1.2',
  command: 'npm run test:coverage',
  scope: 'src/domain/** and src/application/** exercised by tests/application, tests/data, tests/domain, tests/presentation',
  thresholdPolicy: 'no threshold is configured and none was lowered for this report',
  totals: {
    ...total,
    statements: raw.total?.statements?.pct ?? 0,
    branches: raw.total?.branches?.pct ?? 0,
    functions: raw.total?.functions?.pct ?? 0,
    lines: raw.total?.lines?.pct ?? 0,
    files: Object.keys(files).length,
  },
  files,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(`coverage summary: ${Object.keys(files).length} files -> ${path.relative(REPO, OUT)}`);
