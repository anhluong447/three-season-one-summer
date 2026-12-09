import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

/* ============================================================================
 * vite.config.ts — the R01 shell build.
 *
 * Root is foundation/web so that the new shell owns `/` while the immutable
 * legacy artifact keeps its own route (`/legacy/artifact.html`, served from
 * web/public). Neither renderer is bundled with the other.
 *
 * Entries are discovered, not faked: every top-level page under web/ and
 * web/assets/ becomes an input. `web/index.html` is required — if it is missing
 * the build stops with an explicit ownership message instead of emitting a
 * half-empty dist.
 *
 * Alias contract with the compatibility-bridge workstream:
 *   '@' -> <repo>/src   (single source root; see tsconfig.base.json baseUrl/paths)
 * ========================================================================== */

const foundationDir = path.resolve(import.meta.dirname);
const repoRoot = path.resolve(foundationDir, '..');
const webRoot = path.join(foundationDir, 'web');
const legacyArtifact = path.join(webRoot, 'public', 'legacy', 'artifact.html');

function discoverEntries(): Record<string, string> {
  if (!fs.existsSync(webRoot)) {
    throw new Error(`missing web root: ${webRoot}`);
  }
  const entries: Record<string, string> = {};
  const htmlFiles = (dir: string): string[] => {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.html'))
      .sort();
  };

  for (const name of htmlFiles(webRoot)) {
    const key = path.basename(name, '.html');
    entries[key === 'index' ? 'main' : key] = path.join(webRoot, name);
  }

  const assetsDir = path.join(webRoot, 'assets');
  for (const name of htmlFiles(assetsDir)) {
    entries[`assets-${path.basename(name, '.html')}`] = path.join(assetsDir, name);
  }

  if (entries.main === undefined) {
    throw new Error(
      'foundation/web/index.html is missing. The compatibility-bridge workstream owns the shell page; ' +
        'the build will not invent an entry point.',
    );
  }
  return entries;
}

export default defineConfig({
  root: webRoot,
  base: './',
  publicDir: 'public',
  appType: 'mpa',
  resolve: {
    // Keep in sync with vitest.config.ts, tsconfig.base.json paths and
    // tools/architecture/rules.json aliases.
    alias: {
      '@': path.join(repoRoot, 'src'),
      '@domain': path.join(repoRoot, 'src', 'domain'),
      '@application': path.join(repoRoot, 'src', 'application'),
      '@data': path.join(repoRoot, 'src', 'data'),
      '@presentation': path.join(repoRoot, 'src', 'presentation'),
      '@infrastructure': path.join(repoRoot, 'src', 'infrastructure'),
      '@bootstrap': path.join(repoRoot, 'src', 'bootstrap'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: [repoRoot] },
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  build: {
    outDir: path.resolve(foundationDir, 'dist'),
    emptyOutDir: true,
    sourcemap: true,
    target: 'es2022',
    rollupOptions: { input: discoverEntries() },
  },
});
