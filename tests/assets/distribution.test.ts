import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AssetError } from '../../foundation/tools/assets/core.ts';
import {
  generateCredits,
  validateAssetsManifest,
  type AssetEntry,
} from '../../foundation/tools/assets/model.ts';
import {
  makeEntry,
  makeManifest,
  registry,
  tempWorkspace,
  writeRuntimeModel,
  writeSourceBundle,
  fixtureGlb,
} from './support.ts';

async function preparedEntry(publicRoot: string, sourceRoot: string): Promise<AssetEntry> {
  const entry = makeEntry({
    id: 'prop.valid.001',
    status: 'processed',
    triangles: 1,
  });
  const bytes = await fixtureGlb();
  writeRuntimeModel({ root: publicRoot, publicRoot, sourceRoot, cleanup: () => undefined }, entry, bytes);
  writeSourceBundle({ root: sourceRoot, publicRoot, sourceRoot, cleanup: () => undefined }, entry, bytes);
  return entry;
}

function manifestIssues(manifest: ReturnType<typeof makeManifest>, publicRoot: string, sourceRoot: string): string {
  try {
    validateAssetsManifest(manifest, registry(), { checkFiles: true, publicRoot, sourceRoot });
    return '';
  } catch (error) {
    expect(error).toBeInstanceOf(AssetError);
    return (error as AssetError).details.join('\n');
  }
}

describe('distribution evidence', () => {
  it('verifies a promoted asset against real temp files', async () => {
    const workspace = tempWorkspace();
    try {
      const entry = await preparedEntry(workspace.publicRoot, workspace.sourceRoot);
      expect(manifestIssues(makeManifest([entry]), workspace.publicRoot, workspace.sourceRoot)).toBe('');
    } finally {
      workspace.cleanup();
    }
  });

  it('detects runtime hash tampering and missing files', async () => {
    const workspace = tempWorkspace();
    try {
      const entry = await preparedEntry(workspace.publicRoot, workspace.sourceRoot);
      if (entry.runtime.path === null) throw new Error('expected a runtime path');
      const runtime = path.join(workspace.publicRoot, entry.runtime.path);
      fs.writeFileSync(runtime, new Uint8Array([1, 2, 3]));
      expect(manifestIssues(makeManifest([entry]), workspace.publicRoot, workspace.sourceRoot)).toContain(
        'RUNTIME_HASH_MISMATCH',
      );
      fs.rmSync(runtime);
      expect(manifestIssues(makeManifest([entry]), workspace.publicRoot, workspace.sourceRoot)).toContain('RUNTIME_MISSING');
    } finally {
      workspace.cleanup();
    }
  });

  it('detects source bundle tampering', async () => {
    const workspace = tempWorkspace();
    try {
      const entry = await preparedEntry(workspace.publicRoot, workspace.sourceRoot);
      const primary = entry.source.sourceFiles[0];
      if (primary === undefined) throw new Error('expected a source file');
      fs.writeFileSync(path.join(workspace.sourceRoot, entry.id, primary.path), new Uint8Array([9, 9, 9]));
      expect(manifestIssues(makeManifest([entry]), workspace.publicRoot, workspace.sourceRoot)).toContain(
        'SOURCE_HASH_MISMATCH',
      );
    } finally {
      workspace.cleanup();
    }
  });

  it('refuses runtime files outside assets/models', async () => {
    const workspace = tempWorkspace();
    try {
      const entry = await preparedEntry(workspace.publicRoot, workspace.sourceRoot);
      entry.runtime.path = 'assets/../../secret.glb';
      expect(manifestIssues(makeManifest([entry]), workspace.publicRoot, workspace.sourceRoot)).toContain('PATH_UNSAFE');
      entry.runtime.path = 'elsewhere/model.glb';
      expect(manifestIssues(makeManifest([entry]), workspace.publicRoot, workspace.sourceRoot)).toContain('PATH_UNPUBLISHED');
    } finally {
      workspace.cleanup();
    }
  });
});

describe('credits', () => {
  it('lists only promoted assets, deterministically, with required credit', () => {
    const cc0 = makeEntry({ id: 'prop.cc0.001', status: 'processed', runtimeSha: 'c'.repeat(64), runtimeBytes: 10, triangles: 1 });
    const ccby = makeEntry({
      id: 'street.ccby.001',
      status: 'previewed',
      licenseId: 'CC-BY-4.0',
      attribution: 'Street Cone by Test Author, CC BY 4.0',
      runtimeSha: 'd'.repeat(64),
      runtimeBytes: 10,
      triangles: 1,
    });
    const draft = makeEntry({ id: 'prop.draft.001', status: 'validated' });
    const manifest = makeManifest([cc0, ccby, draft]);
    const text = generateCredits(manifest, registry());
    expect(text).toContain('prop.cc0.001');
    expect(text).toContain('street.ccby.001');
    expect(text).toContain('Street Cone by Test Author, CC BY 4.0');
    expect(text).not.toContain('prop.draft.001');
    expect(generateCredits(manifest, registry())).toBe(text);
  });

  it('says so when nothing is promoted', () => {
    expect(generateCredits(makeManifest([makeEntry()]), registry())).toContain('No third-party assets');
  });
});
