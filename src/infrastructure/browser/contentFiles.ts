/**
 * Content files for the native browser build.
 *
 * The V2 data directory is bundled at build time (one module per JSON file), so
 * the native game boots from the same authored records the headless tests read
 * and never fetches content at runtime. Keys are preserved relative to `data/`
 * (for example `characters/mira.json`) because `loadContent` addresses records
 * by that path.
 *
 * The glob is the only place that knows where content lives on disk; validation
 * stays in `loadContent`.
 */

const DATA_PREFIX = '/data/';

export function readContentFiles(): Readonly<Record<string, unknown>> {
  const modules = import.meta.glob('../../../data/**/*.json', {
    eager: true,
    import: 'default',
  });
  const files: Record<string, unknown> = {};
  for (const [modulePath, value] of Object.entries(modules)) {
    const marker = modulePath.lastIndexOf(DATA_PREFIX);
    if (marker < 0) continue;
    files[modulePath.slice(marker + DATA_PREFIX.length)] = value;
  }
  if (Object.keys(files).length === 0) {
    throw new Error('no V2 content files were bundled; the data/ directory is missing from the build');
  }
  return files;
}
