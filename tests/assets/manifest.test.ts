import { describe, expect, it } from 'vitest';
import { AssetError } from '../../foundation/tools/assets/core.ts';
import {
  validateAssetsManifest,
  validateScene,
  type AssetsManifest,
} from '../../foundation/tools/assets/model.ts';
import { makeEntry, makeManifest, registry } from './support.ts';

function promotedEntry(): ReturnType<typeof makeEntry> {
  return makeEntry({
    status: 'processed',
    runtimeSha: 'b'.repeat(64),
    runtimeBytes: 100,
    triangles: 1,
  });
}

function sceneIssuesOf(scene: unknown): string {
  try {
    validateScene(scene, new Set(['prop.test.001']));
    return '';
  } catch (error) {
    expect(error).toBeInstanceOf(AssetError);
    return (error as AssetError).details.join(' | ');
  }
}

function issuesOf(manifest: AssetsManifest): string {
  try {
    validateAssetsManifest(manifest, registry(), { checkFiles: false });
    throw new Error('manifest unexpectedly validated');
  } catch (error) {
    expect(error).toBeInstanceOf(AssetError);
    return (error as AssetError).details.join('\n');
  }
}

describe('asset manifest schema and semantics', () => {
  it('accepts a valid quarantine entry', () => {
    const manifest = validateAssetsManifest(makeManifest([makeEntry()]), registry(), { checkFiles: false });
    expect(manifest.assets).toHaveLength(1);
  });

  it('rejects duplicate ids', () => {
    const manifest = makeManifest([makeEntry(), makeEntry()]);
    expect(issuesOf(manifest)).toContain('DUPLICATE_ID');
  });

  it('rejects traversal and absolute runtime paths', () => {
    for (const runtimePath of ['../escape.glb', '/etc/passwd', 'assets/../../escape.glb', 'C:/escape.glb']) {
      const issues = issuesOf(makeManifest([makeEntry({ runtimePath })]));
      expect(issues).toContain('PATH_UNSAFE');
    }
  });

  it('rejects an unknown license id', () => {
    expect(issuesOf(makeManifest([makeEntry({ licenseId: 'MIT' })]))).toContain('UNKNOWN_LICENSE');
  });

  it('rejects a promoted asset without browser distribution permission', () => {
    const entry = promotedEntry();
    entry.source.browserDistribution = 'review-required';
    const issues = issuesOf(makeManifest([entry]));
    expect(issues).toContain('DISTRIBUTION_NOT_ALLOWED');
  });

  it('rejects a promoted asset with a non-redistributable license', () => {
    const entry = promotedEntry();
    entry.source.licenseId = 'LicenseRef-Proprietary';
    entry.source.browserDistribution = 'allowed';
    const issues = issuesOf(makeManifest([entry]));
    expect(issues).toContain('DISTRIBUTION_CONFLICT');
  });

  it('rejects production approval without a recorded visual approval', () => {
    const entry = promotedEntry();
    entry.status = 'approved-for-production';
    const issues = issuesOf(makeManifest([entry]));
    expect(issues).toContain('STYLE_NOT_APPROVED');
  });

  it('requires attribution text for CC BY', () => {
    const entry = makeEntry({ licenseId: 'CC-BY-4.0', attribution: '' });
    expect(issuesOf(makeManifest([entry]))).toContain('ATTRIBUTION_MISSING');
  });

  it('rejects a promoted asset with missing measured metrics', () => {
    const entry = promotedEntry();
    entry.metrics.triangles = null;
    entry.metrics.bounds = null;
    expect(issuesOf(makeManifest([entry]))).toContain('METRICS_MISSING');
  });

  it('rejects unsupported required extensions', () => {
    const entry = promotedEntry();
    entry.runtime.requiredExtensions = ['EXT_unknown_extension'];
    expect(issuesOf(makeManifest([entry]))).toContain('UNSUPPORTED_EXTENSION');
  });

  it('rejects non-finite or zero transforms', () => {
    const entry = promotedEntry();
    entry.runtime.scale = [0, 1, 1];
    expect(issuesOf(makeManifest([entry]))).toContain('BAD_SCALE');
    entry.runtime.scale = [1, 1, 1];
    entry.runtime.rotationDegrees = [Number.NaN, 0, 0];
    expect(issuesOf(makeManifest([entry]))).toContain('BAD_ROTATION');
  });
});

describe('scene definition contract', () => {
  const base = {
    schemaVersion: 1,
    id: 'test-study',
    units: 'meters',
    instances: [
      { id: 'one', assetId: 'prop.test.001', position: [0, 0, 0], rotationYDegrees: 0 },
      { id: 'two', assetId: 'prop.test.001', position: [2, 0, 0], rotationYDegrees: 90 },
    ],
    cameraPreset: 'study-three-quarter',
    lightingPreset: 'neutral-studio',
  } as const;

  it('accepts a valid scene with known assets', () => {
    expect(validateScene(base, new Set(['prop.test.001'])).instances).toHaveLength(2);
  });

  it('rejects a missing asset reference', () => {
    const unknown = {
      ...base,
      instances: [{ id: 'one', assetId: 'prop.missing.001', position: [0, 0, 0], rotationYDegrees: 0 }],
    };
    expect(sceneIssuesOf(unknown)).toContain('MISSING_ASSET');
  });

  it('rejects duplicate instance ids', () => {
    const duplicate = {
      ...base,
      instances: [
        { id: 'same', assetId: 'prop.test.001', position: [0, 0, 0], rotationYDegrees: 0 },
        { id: 'same', assetId: 'prop.test.001', position: [1, 0, 0], rotationYDegrees: 0 },
      ],
    };
    expect(sceneIssuesOf(duplicate)).toContain('DUPLICATE_INSTANCE');
  });

  it('rejects non-finite transforms and non-positive scale', () => {
    const bad = {
      ...base,
      instances: [{ id: 'one', assetId: 'prop.test.001', position: [0, 0, Number.NaN], rotationYDegrees: 0 }],
    };
    expect(sceneIssuesOf(bad)).toContain('BAD_POSITION');
    const negative = {
      ...base,
      instances: [{ id: 'one', assetId: 'prop.test.001', position: [0, 0, 0], rotationYDegrees: 0, scale: [-1, 1, 1] }],
    };
    expect(sceneIssuesOf(negative)).toMatch(/exclusiveMinimum|BAD_SCALE|SCENE_INVALID/);
  });
});
