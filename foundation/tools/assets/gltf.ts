/* ============================================================================
 * gltf.ts — structural GLB inspection, Khronos validation, ground-pivot
 * normalization and profile-based optimization.
 *
 * None of these functions touch the network or the filesystem except where a
 * path is passed explicitly; tests build documents in memory and round-trip
 * them through the same code the CLI uses.
 * ========================================================================== */
import { Document, NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { validateBytes } from 'gltf-validator';
import { AssetError } from './core.ts';
import type { AssetBounds, AssetMetrics, AssetValidation, NormalizeConfig } from './model.ts';

export interface GlbJson {
  asset?: { version?: string; generator?: string };
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  scenes?: unknown[];
}

export interface ParsedGlb {
  json: GlbJson;
  binLength: number;
  totalLength: number;
}

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;

export function createIO(): NodeIO {
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
}

/** Parse the GLB container (magic, version, chunk bounds) before handing bytes to a decoder. */
export function parseGlb(bytes: Uint8Array): ParsedGlb {
  if (bytes.byteLength < 20) throw new AssetError('GLB_TRUNCATED', 'GLB is shorter than a header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new AssetError('GLB_MAGIC', 'missing glTF magic');
  const version = view.getUint32(4, true);
  if (version !== 2) throw new AssetError('GLB_VERSION', `unsupported GLB version ${version}`);
  const declared = view.getUint32(8, true);
  if (declared !== bytes.byteLength) {
    throw new AssetError('GLB_LENGTH', `declared length ${declared} != actual ${bytes.byteLength}`);
  }
  const chunkLength = view.getUint32(12, true);
  const chunkType = view.getUint32(16, true);
  if (chunkType !== JSON_CHUNK) throw new AssetError('GLB_CHUNK', 'first chunk is not JSON');
  if (20 + chunkLength > bytes.byteLength) throw new AssetError('GLB_TRUNCATED', 'JSON chunk exceeds file');
  const jsonText = new TextDecoder().decode(bytes.subarray(20, 20 + chunkLength));
  let json: GlbJson;
  try {
    json = JSON.parse(jsonText) as GlbJson;
  } catch {
    throw new AssetError('GLB_JSON', 'JSON chunk is not valid JSON');
  }
  let binLength = 0;
  const binOffset = 20 + chunkLength;
  if (binOffset + 8 <= bytes.byteLength) {
    const binChunkLength = view.getUint32(binOffset, true);
    const binChunkType = view.getUint32(binOffset + 4, true);
    if (binChunkType !== 0x004e4942) throw new AssetError('GLB_CHUNK', 'second chunk is not BIN');
    if (binOffset + 8 + binChunkLength > bytes.byteLength) throw new AssetError('GLB_TRUNCATED', 'BIN chunk exceeds file');
    binLength = binChunkLength;
  }
  return { json, binLength, totalLength: bytes.byteLength };
}

export async function readDocument(bytes: Uint8Array): Promise<Document> {
  parseGlb(bytes);
  await MeshoptDecoder.ready;
  try {
    return await createIO().readBinary(bytes);
  } catch (error) {
    throw new AssetError('GLB_DECODE', `glTF Transform could not read the GLB: ${(error as Error).message}`);
  }
}

function transformPoint(matrix: number[], point: readonly number[]): [number, number, number] {
  const [x = 0, y = 0, z = 0] = point;
  const m0 = matrix[0] ?? 1;
  const m1 = matrix[1] ?? 0;
  const m2 = matrix[2] ?? 0;
  const m4 = matrix[4] ?? 0;
  const m5 = matrix[5] ?? 1;
  const m6 = matrix[6] ?? 0;
  const m8 = matrix[8] ?? 0;
  const m9 = matrix[9] ?? 0;
  const m10 = matrix[10] ?? 1;
  const m12 = matrix[12] ?? 0;
  const m13 = matrix[13] ?? 0;
  const m14 = matrix[14] ?? 0;
  return [m0 * x + m4 * y + m8 * z + m12, m1 * x + m5 * y + m9 * z + m13, m2 * x + m6 * y + m10 * z + m14];
}

function emptyBounds(): AssetBounds {
  return {
    min: [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
    max: [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY],
    size: [0, 0, 0],
  };
}

export function measureDocument(doc: Document): { metrics: AssetMetrics; bounds: AssetBounds; meshes: number; nodes: number } {
  let triangles = 0;
  let primitives = 0;
  let meshes = 0;
  let nodes = 0;
  const bounds = emptyBounds();
  for (const scene of doc.getRoot().listScenes()) {
    scene.traverse((node: Node) => {
      const mesh = node.getMesh();
      if (mesh === null) return;
      nodes += 1;
      meshes += 1;
      const matrix = Array.from(node.getWorldMatrix());
      for (const primitive of mesh.listPrimitives()) {
        primitives += 1;
        const indices = primitive.getIndices();
        const position = primitive.getAttribute('POSITION');
        const count = indices?.getCount() ?? position?.getCount() ?? 0;
        triangles += Math.floor(count / 3);
        const min = position?.getMin([]);
        const max = position?.getMax([]);
        if (min === null || min === undefined || max === null || max === undefined) continue;
        for (let corner = 0; corner < 8; corner += 1) {
          const source = [
            (corner & 1) === 0 ? (min[0] ?? 0) : (max[0] ?? 0),
            (corner & 2) === 0 ? (min[1] ?? 0) : (max[1] ?? 0),
            (corner & 4) === 0 ? (min[2] ?? 0) : (max[2] ?? 0),
          ];
          const point = transformPoint(matrix, source);
          for (let axis = 0; axis < 3; axis += 1) {
            const value = point[axis] ?? 0;
            if (!Number.isFinite(value)) throw new AssetError('NON_FINITE_BOUNDS', 'transformed bounds are not finite');
            if (value < (bounds.min[axis] ?? 0)) bounds.min[axis] = value;
            if (value > (bounds.max[axis] ?? 0)) bounds.max[axis] = value;
          }
        }
      }
    });
  }
  for (let axis = 0; axis < 3; axis += 1) {
    bounds.size[axis] = (bounds.max[axis] ?? 0) - (bounds.min[axis] ?? 0);
  }
  if (!Number.isFinite(bounds.min[0])) {
    bounds.min = [0, 0, 0];
    bounds.max = [0, 0, 0];
    bounds.size = [0, 0, 0];
  }
  let accessorBytes = 0;
  for (const accessor of doc.getRoot().listAccessors()) accessorBytes += accessor.getArray()?.byteLength ?? 0;
  let textureBytes = 0;
  for (const texture of doc.getRoot().listTextures()) {
    const sizeOfTexture = texture.getSize();
    if (sizeOfTexture !== null) {
      const [width, height] = sizeOfTexture;
      if (width > 0 && height > 0) textureBytes += Math.round(width * height * 4 * 1.3333);
    }
  }
  const materials = doc.getRoot().listMaterials().length;
  const textures = doc.getRoot().listTextures().length;
  const animations = doc.getRoot().listAnimations().length;
  return {
    metrics: {
      triangles,
      primitives,
      materials,
      textures,
      animations,
      bytes: 0,
      bounds,
      gpuMemoryEstimateBytes: accessorBytes + textureBytes,
    },
    bounds,
    meshes,
    nodes,
  };
}

export function structuralIssues(doc: Document): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  for (const node of doc.getRoot().listNodes()) {
    if (ids.has(node.getName())) issues.push(`duplicate node name ${node.getName()}`);
    ids.add(node.getName());
    const matrix = Array.from(node.getWorldMatrix());
    const determinant =
      (matrix[0] ?? 1) * ((matrix[5] ?? 1) * (matrix[10] ?? 1) - (matrix[6] ?? 0) * (matrix[9] ?? 0)) -
      (matrix[4] ?? 0) * ((matrix[1] ?? 0) * (matrix[10] ?? 1) - (matrix[2] ?? 0) * (matrix[9] ?? 0)) +
      (matrix[8] ?? 0) * ((matrix[1] ?? 0) * (matrix[6] ?? 0) - (matrix[2] ?? 0) * (matrix[5] ?? 1));
    if (determinant < 0) issues.push(`node ${node.getName()} has a mirrored (negative determinant) transform`);
    const mesh = node.getMesh();
    if (mesh === null) continue;
    for (const primitive of mesh.listPrimitives()) {
      for (const semantic of ['POSITION', 'NORMAL', 'TEXCOORD_0'] as const) {
        const accessor = primitive.getAttribute(semantic);
        if (accessor === null) continue;
        const array = accessor.getArray();
        if (array === null) continue;
        for (let index = 0; index < array.length; index += 1) {
          const value = array[index];
          if (typeof value === 'number' && !Number.isFinite(value)) {
            issues.push(`non-finite ${semantic} at ${mesh.getName()} index ${index}`);
            break;
          }
        }
      }
    }
  }
  return issues;
}

export async function validateGlb(bytes: Uint8Array, uri = 'asset.glb'): Promise<AssetValidation> {
  parseGlb(bytes);
  const report = await validateBytes(bytes, { uri, maxIssues: 500 }).catch((error: Error) => {
    throw new AssetError('VALIDATOR_FAILED', `Khronos validator failed: ${error.message}`);
  });
  const messages = report.issues.messages.map((message) => ({
    code: message.code,
    severity: message.severity,
    message: message.message,
  }));
  return {
    validator: `Khronos glTF Validator ${report.validatorVersion}`,
    errors: report.issues.numErrors,
    warnings: report.issues.numWarnings,
    infos: report.issues.numInfos,
    messages,
  };
}

export function quaternionFromYDegrees(degrees: number): [number, number, number, number] {
  const half = (degrees * Math.PI) / 360;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/**
 * Wrap the top-level nodes of every scene in one root node, then apply scale,
 * a Y rotation and a ground-center translation. Geometry, skins, morph targets
 * and animations are untouched; only the wrapper transform changes.
 */
export function normalizeDocument(doc: Document, config: NormalizeConfig): { before: AssetBounds; after: AssetBounds } {
  const before = measureDocument(doc).bounds;
  const rotation = quaternionFromYDegrees(config.rotationYDegrees);
  for (const scene of doc.getRoot().listScenes()) {
    const roots = scene.listChildren();
    if (roots.length === 0) continue;
    const wrapper = doc.createNode('__normalize_root');
    wrapper.setRotation(rotation);
    wrapper.setScale([config.scale, config.scale, config.scale]);
    scene.addChild(wrapper);
    for (const node of roots) wrapper.addChild(node);
  }
  const afterRotation = measureDocument(doc).bounds;
  if (config.ground) {
    const centerX = (afterRotation.min[0] + afterRotation.max[0]) / 2;
    const centerZ = (afterRotation.min[2] + afterRotation.max[2]) / 2;
    for (const wrapper of doc.getRoot().listNodes().filter((node) => node.getName() === '__normalize_root')) {
      const current = wrapper.getTranslation();
      wrapper.setTranslation([current[0] - centerX, current[1] - afterRotation.min[1], current[2] - centerZ]);
    }
  }
  const after = measureDocument(doc).bounds;
  return { before, after };
}

export interface OptimizeProfile {
  name: 'interior-prop' | 'architecture' | 'nature' | 'coastal';
  textureSize: number;
  textureQuality: number;
  meshoptLevel: 'medium' | 'high';
}

export const OPTIMIZE_PROFILES: Record<OptimizeProfile['name'], OptimizeProfile> = {
  'interior-prop': { name: 'interior-prop', textureSize: 1024, textureQuality: 82, meshoptLevel: 'high' },
  architecture: { name: 'architecture', textureSize: 2048, textureQuality: 82, meshoptLevel: 'high' },
  nature: { name: 'nature', textureSize: 1024, textureQuality: 85, meshoptLevel: 'medium' },
  coastal: { name: 'coastal', textureSize: 1024, textureQuality: 82, meshoptLevel: 'medium' },
};

export async function optimizeDocument(doc: Document, profile: OptimizeProfile): Promise<string[]> {
  const changes: string[] = [];
  await MeshoptEncoder.ready;
  await doc.transform(dedup(), prune({ keepAttributes: true }));
  changes.push('dedup', 'prune');
  await doc.transform(
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      resize: [profile.textureSize, profile.textureSize],
      slots: /^(?!normalTexture).*$/,
      quality: profile.textureQuality,
      limitInputPixels: false,
    }),
  );
  changes.push(`textureCompress:webp@${profile.textureSize}px`);
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: profile.meshoptLevel }));
  changes.push(`meshopt:${profile.meshoptLevel}`, 'quantize:KHR_mesh_quantization');
  return changes;
}

export function requiredExtensionsOf(doc: Document): string[] {
  return doc
    .getRoot()
    .listExtensionsRequired()
    .map((extension) => extension.extensionName)
    .sort();
}

export async function writeGlb(doc: Document): Promise<Uint8Array> {
  return createIO().writeBinary(doc);
}
