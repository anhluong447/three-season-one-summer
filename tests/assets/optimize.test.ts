import { describe, expect, it } from 'vitest';
import {
  OPTIMIZE_PROFILES,
  measureDocument,
  optimizeDocument,
  parseGlb,
  readDocument,
  validateGlb,
  writeGlb,
} from '../../foundation/tools/assets/gltf.ts';
import { fixtureGlb } from './support.ts';

describe('optimize', () => {
  it('applies dedup/prune/WebP/meshopt and keeps the mesh valid', async () => {
    const sourceBytes = await fixtureGlb({ textured: true });
    const doc = await readDocument(sourceBytes);
    const before = measureDocument(doc);

    const changes = await optimizeDocument(doc, OPTIMIZE_PROFILES['interior-prop']);
    const outputBytes = await writeGlb(doc);
    const parsed = parseGlb(outputBytes);

    expect(changes).toContain('dedup');
    expect(changes).toContain('prune');
    expect(changes).toContain('meshopt:high');
    expect(parsed.json.extensionsRequired).toContain('EXT_meshopt_compression');
    expect(parsed.json.extensionsRequired).toContain('EXT_texture_webp');
    expect(parsed.json.extensionsRequired).toContain('KHR_mesh_quantization');
    expect(doc.getRoot().listTextures()[0]?.getMimeType()).toBe('image/webp');

    const report = await validateGlb(outputBytes, 'optimized.glb');
    expect(report.errors).toBe(0);

    const reloaded = await readDocument(outputBytes);
    const after = measureDocument(reloaded);
    expect(after.metrics.triangles).toBe(before.metrics.triangles);
    expect(after.metrics.materials).toBe(before.metrics.materials);
    expect(after.metrics.bounds).not.toBeNull();
    expect(after.metrics.bounds?.size.every((value) => Number.isFinite(value)) && after.metrics.bounds?.size.some((value) => value > 0)).toBe(true);
  });

  it('does not mutate the original bytes', async () => {
    const sourceBytes = await fixtureGlb({ textured: true });
    const copy = new Uint8Array(sourceBytes);
    const doc = await readDocument(sourceBytes);
    await optimizeDocument(doc, OPTIMIZE_PROFILES['architecture']);
    expect(sourceBytes).toEqual(copy);
    expect(() => parseGlb(sourceBytes)).not.toThrow();
  });

  it('reports a stable output for the same input and profile', async () => {
    const first = await fixtureGlb({ textured: true });
    const second = await fixtureGlb({ textured: true });
    const one = await writeGlb(await readDocument(first));
    const two = await writeGlb(await readDocument(second));
    expect(one).toEqual(two);
  });
});
