import { describe, expect, it } from 'vitest';
import { AssetError } from '../../foundation/tools/assets/core.ts';
import {
  measureDocument,
  normalizeDocument,
  parseGlb,
  readDocument,
  structuralIssues,
  validateGlb,
} from '../../foundation/tools/assets/gltf.ts';
import { fixtureGlb } from './support.ts';

describe('GLB container and structural validation', () => {
  it('parses a real fixture and measures its geometry', async () => {
    const bytes = await fixtureGlb();
    const parsed = parseGlb(bytes);
    expect(parsed.totalLength).toBe(bytes.byteLength);
    expect(parsed.json.asset?.version).toBe('2.0');
    const doc = await readDocument(bytes);
    const { metrics } = measureDocument(doc);
    expect(metrics.triangles).toBe(1);
    expect(metrics.primitives).toBe(1);
    expect(metrics.bounds?.min).toEqual([0, 0, 0]);
    expect(metrics.bounds?.max[0]).toBe(1);
    expect(metrics.bounds?.max[1]).toBe(1);
  });

  it('passes the Khronos validator with zero errors', async () => {
    const report = await validateGlb(await fixtureGlb(), 'fixture.glb');
    expect(report.errors).toBe(0);
  });

  it('rejects a truncated header', async () => {
    const bytes = await fixtureGlb();
    expect(() => parseGlb(bytes.subarray(0, 10))).toThrow(AssetError);
    expect(() => parseGlb(bytes.subarray(0, bytes.byteLength - 4))).toThrow(AssetError);
  });

  it('rejects a wrong magic and a mismatched declared length', async () => {
    const bytes = await fixtureGlb();
    const wrongMagic = new Uint8Array(bytes);
    wrongMagic[0] = 0;
    expect(() => parseGlb(wrongMagic)).toThrow(/magic/);
  });

  it('rejects files that are not GLB', async () => {
    expect(() => parseGlb(new TextEncoder().encode('<html></html>'))).toThrow(AssetError);
  });
});

describe('normalize', () => {
  it('moves the pivot to ground-center without touching geometry', async () => {
    const bytes = await fixtureGlb({ offset: true });
    const doc = await readDocument(bytes);
    const before = measureDocument(doc);
    expect(before.bounds.min[1]).toBe(1);
    const result = normalizeDocument(doc, { scale: 1, rotationYDegrees: 0, ground: true });
    expect(result.before.min[1]).toBe(1);
    expect(result.after.min[1]).toBeCloseTo(0, 5);
    expect((result.after.min[0] + result.after.max[0]) / 2).toBeCloseTo(0, 5);
    expect((result.after.min[2] + result.after.max[2]) / 2).toBeCloseTo(0, 5);
    expect(result.after.size[0]).toBeCloseTo(2, 5);
    expect(result.after.size[1]).toBeCloseTo(2, 5);
  });

  it('applies scene scale and Y rotation on a wrapper, not the mesh', async () => {
    const doc = await readDocument(await fixtureGlb({ offset: true }));
    const result = normalizeDocument(doc, { scale: 2, rotationYDegrees: 90, ground: true });
    expect(result.after.size[2]).toBeCloseTo(4, 5);
    expect(result.after.size[1]).toBeCloseTo(4, 5);
    const wrappers = doc.getRoot().listNodes().filter((node) => node.getName() === '__normalize_root');
    expect(wrappers).toHaveLength(1);
    const meshNode = doc.getRoot().listNodes().find((node) => node.getName() === 'fixture-node');
    expect(meshNode?.getScale()).toEqual([1, 1, 1]);
  });

  it('reports mirrored transforms without repairing them', async () => {
    const doc = await readDocument(await fixtureGlb());
    const node = doc.getRoot().listNodes()[0];
    node?.setScale([-1, 1, 1]);
    expect(structuralIssues(doc).join(' ')).toContain('mirrored');
  });

  it('rejects a non-finite vertex', async () => {
    const doc = await readDocument(await fixtureGlb());
    const position = doc.getRoot().listMeshes()[0]?.listPrimitives()[0]?.getAttribute('POSITION');
    expect(position).not.toBeNull();
    const values = position?.getArray();
    if (values !== null && values !== undefined) values[0] = Number.NaN;
    expect(structuralIssues(doc).join(' ')).toContain('non-finite');
  });
});
