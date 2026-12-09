/* ============================================================================
 * store.ts — manifest read/write, deterministic upsert and the append-only
 * processing log. Every CLI command goes through here so the file layout stays
 * one contract.
 * ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import {
  ART_DIR,
  ASSETS_FILE,
  CANDIDATES_FILE,
  PROCESSING_LOG,
  ensureDir,
  writeJsonAtomic,
  writeTextAtomic,
} from './core.ts';
import {
  loadAssetsManifest,
  loadCandidateRegister,
  type AssetEntry,
  type AssetsManifest,
  type CandidateRegister,
} from './model.ts';

export function assetManifestExists(): boolean {
  return fs.existsSync(ASSETS_FILE);
}

export function loadAssets(): AssetsManifest {
  if (!assetManifestExists()) return { schemaVersion: 1, assets: [] };
  return loadAssetsManifest(ASSETS_FILE);
}

export function loadCandidates(): CandidateRegister {
  return loadCandidateRegister(CANDIDATES_FILE);
}

export function saveAssets(manifest: AssetsManifest): void {
  const sorted: AssetsManifest = {
    schemaVersion: 1,
    assets: [...manifest.assets].sort((left, right) => left.id.localeCompare(right.id)),
  };
  writeJsonAtomic(ASSETS_FILE, sorted);
}

export function upsertAsset(manifest: AssetsManifest, entry: AssetEntry): void {
  const index = manifest.assets.findIndex((candidate) => candidate.id === entry.id);
  if (index >= 0) manifest.assets[index] = entry;
  else manifest.assets.push(entry);
}

export function findAsset(manifest: AssetsManifest, id: string): AssetEntry {
  const entry = manifest.assets.find((candidate) => candidate.id === id);
  if (entry === undefined) throw new Error(`unknown asset id ${id}`);
  return entry;
}

export interface ProcessingEvent {
  at: string;
  assetId: string;
  command: string;
  status: string;
  inputHash: string | null;
  outputHash: string | null;
  bytes: number | null;
  toolchain: Record<string, string>;
  note: string;
}

export function appendProcessingLog(event: ProcessingEvent): void {
  ensureDir(path.dirname(PROCESSING_LOG));
  fs.appendFileSync(PROCESSING_LOG, `${JSON.stringify(event)}\n`, 'utf8');
}

export function resetProcessingLog(): void {
  ensureDir(path.dirname(PROCESSING_LOG));
  writeTextAtomic(PROCESSING_LOG, '');
}

export function sourceDirectory(assetId: string): string {
  return path.join(ART_DIR, 'source', assetId);
}

export function quarantineDirectory(assetId: string): string {
  return path.join(ART_DIR, 'quarantine', assetId);
}

/** Primary source file: the GLB, or the .gltf entry point of a bundle. */
export function primarySource(entry: AssetEntry): { path: string; isGlb: boolean } {
  const files = entry.source.sourceFiles;
  const glb = files.find((file) => file.path.toLowerCase().endsWith('.glb'));
  if (glb !== undefined) return { path: glb.path, isGlb: true };
  const gltf = files.find((file) => file.path.toLowerCase().endsWith('.gltf'));
  if (gltf === undefined) throw new Error(`${entry.id} has no .glb or .gltf source`);
  return { path: gltf.path, isGlb: false };
}

