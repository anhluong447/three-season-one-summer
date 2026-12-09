/* ============================================================================
 * support.ts — deterministic fixtures for the offline asset tests. Everything
 * is built in memory or in an OS temp directory; no test touches the network
 * or the production asset folders.
 * ========================================================================== */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Document } from '@gltf-transform/core';
import sharp from 'sharp';
import { bundleHash, sha256 } from '../../foundation/tools/assets/core.ts';
import { createIO, writeGlb } from '../../foundation/tools/assets/gltf.ts';
import type {
  AssetEntry,
  AssetStatus,
  AssetsManifest,
  LicenseRegistry,
  SourceFileRecord,
} from '../../foundation/tools/assets/model.ts';

const HEX = 'a'.repeat(64);

export interface EntryOptions {
  id?: string;
  category?: AssetEntry['category'];
  status?: AssetStatus;
  licenseId?: string;
  browserDistribution?: AssetEntry['source']['browserDistribution'];
  attribution?: string;
  runtimePath?: string | null;
  runtimeSha?: string | null;
  runtimeBytes?: number | null;
  triangles?: number | null;
  requiredExtensions?: string[];
  styleReview?: AssetEntry['style']['reviewStatus'];
  sourceFiles?: SourceFileRecord[];
  sourceSha?: string;
}

export function makeEntry(options: EntryOptions = {}): AssetEntry {
  const id = options.id ?? 'prop.test.001';
  const sourceFiles: SourceFileRecord[] =
    options.sourceFiles ??
    [
      {
        path: 'fixture.glb',
        url: 'https://example.invalid/fixture.glb',
        sha256: HEX,
        bytes: 100,
      },
    ];
  return {
    id,
    category: options.category ?? 'interior',
    status: options.status ?? 'downloaded-quarantine',
    source: {
      provider: 'fixture',
      pageUrl: 'https://example.invalid/source',
      downloadUrl: 'https://example.invalid/download',
      author: 'Test Author',
      licenseId: options.licenseId ?? 'CC0-1.0',
      licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode',
      acquiredAt: '2026-12-09T00:00:00.000Z',
      sha256: options.sourceSha ?? bundleHash(sourceFiles),
      attribution: options.attribution ?? 'Test fixture, CC0 1.0',
      browserDistribution: options.browserDistribution ?? 'allowed',
      distributionRationale: 'Fixture rationale.',
      sourceFiles,
    },
    processing: {
      profile: 'interior-prop',
      toolchain: { gltfTransform: '4.5.1', node: 'test' },
      configHash: HEX,
      changes: [],
      normalize: { scale: 1, rotationYDegrees: 0, ground: true },
    },
    runtime: {
      path: options.runtimePath === undefined ? 'assets/models/interior/prop-test-001.glb' : options.runtimePath,
      sha256: options.runtimeSha === undefined ? null : options.runtimeSha,
      bytes: options.runtimeBytes === undefined ? null : options.runtimeBytes,
      units: 'meters',
      scale: [1, 1, 1],
      rotationDegrees: [0, 0, 0],
      pivot: 'ground-center',
      castShadow: true,
      receiveShadow: true,
      requiredExtensions: options.requiredExtensions ?? [],
    },
    metrics: {
      triangles: options.triangles === undefined ? null : options.triangles,
      primitives: null,
      materials: null,
      textures: null,
      animations: null,
      bytes: null,
      sourceBytes: null,
      bounds: options.triangles === undefined ? null : { min: [0, 0, 0], max: [1, 1, 1], size: [1, 1, 1] },
      gpuMemoryEstimateBytes: null,
    },
    collision: { type: 'box', reviewRequired: true },
    style: {
      collection: 'test',
      materialProfile: 'interior-wood',
      reviewStatus: options.styleReview ?? 'needs-human-review',
    },
    preview: { status: 'not-run', files: [] },
  };
}

export function makeManifest(entries: AssetEntry[]): AssetsManifest {
  return { schemaVersion: 1, assets: entries };
}

export function registry(): LicenseRegistry {
  return {
    schemaVersion: 1,
    licenses: {
      'CC0-1.0': {
        name: 'Creative Commons Zero v1.0 Universal',
        spdx: 'CC0-1.0',
        url: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode',
        requiresAttribution: false,
        redistribution: { browserEmbedding: 'allowed', standaloneRedistribution: 'allowed', modification: 'allowed' },
        notes: '',
      },
      'CC-BY-4.0': {
        name: 'Creative Commons Attribution 4.0 International',
        spdx: 'CC-BY-4.0',
        url: 'https://creativecommons.org/licenses/by/4.0/legalcode',
        requiresAttribution: true,
        redistribution: { browserEmbedding: 'allowed', standaloneRedistribution: 'allowed', modification: 'allowed' },
        notes: '',
      },
      'LicenseRef-Proprietary': {
        name: 'Proprietary test license',
        spdx: 'LicenseRef-Proprietary',
        url: 'https://example.invalid/license',
        requiresAttribution: true,
        redistribution: { browserEmbedding: 'prohibited', standaloneRedistribution: 'prohibited', modification: 'review-required' },
        notes: '',
      },
    },
  };
}

export interface TempWorkspace {
  root: string;
  publicRoot: string;
  sourceRoot: string;
  cleanup: () => void;
}

export function tempWorkspace(): TempWorkspace {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'three-seasons-assets-'));
  const publicRoot = path.join(root, 'public');
  const sourceRoot = path.join(root, 'source');
  fs.mkdirSync(publicRoot, { recursive: true });
  fs.mkdirSync(sourceRoot, { recursive: true });
  return {
    root,
    publicRoot,
    sourceRoot,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

export async function fixtureDocument(options: { offset?: boolean; textured?: boolean } = {}): Promise<Document> {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const positions = doc
    .createAccessor('POSITION')
    .setType('VEC3')
    .setArray(
      new Float32Array(
        options.offset === true
          ? [2, 1, 2, 4, 1, 2, 3, 3, 2]
          : [0, 0, 0, 1, 0, 0, 0.5, 1, 0],
      ),
    )
    .setBuffer(buffer);
  const indices = doc
    .createAccessor('indices')
    .setType('SCALAR')
    .setArray(new Uint16Array([0, 1, 2]))
    .setBuffer(buffer);
  const uvs = doc
    .createAccessor('TEXCOORD_0')
    .setType('VEC2')
    .setArray(new Float32Array([0, 0, 1, 0, 0, 1]))
    .setBuffer(buffer);
  const material = doc.createMaterial('fixture-material').setBaseColorFactor([0.8, 0.6, 0.4, 1]);
  if (options.textured === true) {
    const width = 16;
    const height = 16;
    const pixels = Buffer.alloc(width * height * 3);
    for (let index = 0; index < width * height; index += 1) {
      pixels[index * 3] = (index * 37) % 256;
      pixels[index * 3 + 1] = (index * 73) % 256;
      pixels[index * 3 + 2] = (index * 151) % 256;
    }
    const png = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
    const texture = doc.createTexture('fixture-texture').setImage(new Uint8Array(png)).setMimeType('image/png');
    material.setBaseColorTexture(texture);
  }
  const primitive = doc
    .createPrimitive()
    .setAttribute('POSITION', positions)
    .setAttribute('TEXCOORD_0', uvs)
    .setIndices(indices)
    .setMaterial(material);
  const mesh = doc.createMesh('fixture-mesh').addPrimitive(primitive);
  const node = doc.createNode('fixture-node').setMesh(mesh);
  const scene = doc.createScene('fixture-scene').addChild(node);
  doc.getRoot().setDefaultScene(scene);
  return doc;
}

export async function fixtureGlb(options: { offset?: boolean; textured?: boolean } = {}): Promise<Uint8Array> {
  const doc = await fixtureDocument(options);
  return createIO().writeBinary(doc);
}

export function writeSourceBundle(
  workspace: TempWorkspace,
  entry: AssetEntry,
  bytes: Uint8Array,
): AssetEntry {
  const primary = entry.source.sourceFiles[0];
  if (primary === undefined) throw new Error('fixture entry needs one source file');
  const sourceDir = path.join(workspace.sourceRoot, entry.id);
  fs.mkdirSync(sourceDir, { recursive: true });
  fs.writeFileSync(path.join(sourceDir, primary.path), bytes);
  const updated: SourceFileRecord = {
    ...primary,
    sha256: sha256(bytes),
    bytes: bytes.byteLength,
  };
  entry.source.sourceFiles = [updated];
  entry.source.sha256 = bundleHash([updated]);
  return entry;
}

export function writeRuntimeModel(workspace: TempWorkspace, entry: AssetEntry, bytes: Uint8Array): AssetEntry {
  if (entry.runtime.path === null) throw new Error('runtime path required');
  const target = path.join(workspace.publicRoot, entry.runtime.path);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes);
  entry.runtime.sha256 = sha256(bytes);
  entry.runtime.bytes = bytes.byteLength;
  return entry;
}

export async function writeFixtureGlb(doc: Document): Promise<Uint8Array> {
  return writeGlb(doc);
}
