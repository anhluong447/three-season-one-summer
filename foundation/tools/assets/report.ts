/* ============================================================================
 * report.ts — deterministic Markdown/JSON evidence generated from the
 * manifests. Reports never invent measurements: every number here is copied
 * from `assets.json`, which the pipeline writes from real files.
 * ========================================================================== */
import path from 'node:path';
import { DOWNLOAD_BUDGET_BYTES, REPORT_DIR, ensureDir, formatBytes, relativeToRepo, writeJsonAtomic, writeTextAtomic } from './core.ts';
import { generateCredits, isPromoted, licenseGate, type AssetsManifest, type CandidateRegister, type LicenseRegistry } from './model.ts';
import { toolchainVersions } from './pipeline.ts';

const REPO_ROOT_DOCS = path.resolve(REPORT_DIR, '..', '..', '..', 'docs');

export interface ReportOptions {
  manifest: AssetsManifest;
  candidates: CandidateRegister;
  registry: LicenseRegistry;
  scenes: { id: string; instances: number; description?: string }[];
}

function table(headers: string[], rows: string[][]): string {
  const head = `| ${headers.join(' | ')} |`;
  const divider = `| ${headers.map(() => '---').join(' | ')} |`;
  return [head, divider, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n');
}

export function writeReports(options: ReportOptions): string[] {
  const { manifest, candidates, registry } = options;
  ensureDir(REPORT_DIR);
  const written: string[] = [];
  const generatedAt = new Date().toISOString();
  const toolchain = toolchainVersions();
  const accepted = manifest.assets;
  const statusCounts = new Map<string, number>();
  for (const candidate of candidates.candidates) {
    statusCounts.set(candidate.status, (statusCounts.get(candidate.status) ?? 0) + 1);
  }
  const totalSourceBytes = accepted.reduce((total, entry) => total + (entry.metrics.sourceBytes ?? 0), 0);
  const totalRuntimeBytes = accepted.reduce((total, entry) => total + (entry.runtime.bytes ?? 0), 0);
  const totalTriangles = accepted.reduce((total, entry) => total + (entry.metrics.triangles ?? 0), 0);

  const catalogue = [
    '# R03 asset catalogue',
    '',
    `Generated ${generatedAt} by \`npm run assets:report\`.`,
    '',
    '## Research and acquisition',
    '',
    table(
      ['Status', 'Candidates'],
      [...statusCounts.entries()].sort((left, right) => left[0].localeCompare(right[0])).map(([status, count]) => [status, String(count)]),
    ),
    '',
    `Downloaded source total: **${formatBytes(totalSourceBytes)}** of the 300 MiB budget. Runtime GLB total: **${formatBytes(totalRuntimeBytes)}**.`,
    '',
    '## Acquired assets',
    '',
    table(
      ['Asset', 'Category', 'Status', 'License', 'Triangles', 'Source', 'Runtime', 'Extensions'],
      accepted.map((entry) => [
        `\`${entry.id}\``,
        entry.category,
        entry.status,
        entry.source.licenseId,
        String(entry.metrics.triangles ?? '—'),
        formatBytes(entry.metrics.sourceBytes ?? 0),
        formatBytes(entry.runtime.bytes ?? 0),
        entry.runtime.requiredExtensions.join(', ') || 'none',
      ]),
    ),
    '',
    '## Coherence scenes',
    '',
    table(
      ['Scene', 'Instances', 'Notes'],
      options.scenes.map((scene) => [`\`${scene.id}\``, String(scene.instances), scene.description ?? '']),
    ),
    '',
    '## Preview evidence',
    '',
    'Captures live in `reports/phase-a/r03/previews/`, contact sheets in `reports/phase-a/r03/contact-sheets/`, and coherence scenes in `reports/phase-a/r03/coherence-scenes/`. Aesthetic approval is **NEEDS_REVIEW**: the pipeline cannot substitute a human or vision reviewer.',
    '',
    '## Commands',
    '',
    '```sh',
    'npm run assets:catalogue',
    'npm run assets:fetch -- --id prop.bed.001',
    'npm run assets:inspect -- --id prop.bed.001',
    'npm run assets:validate -- --id prop.bed.001',
    'npm run assets:normalize -- --id prop.bed.001',
    'npm run assets:optimize -- --id prop.bed.001 --profile interior-prop',
    'npm run assets:preview -- --id prop.bed.001',
    'npm run assets:report',
    'npm run assets:verify',
    '```',
    '',
  ].join('\n');
  const catalogueFile = path.join(REPORT_DIR, 'asset-catalogue.md');
  writeTextAtomic(catalogueFile, catalogue);
  written.push(relativeToRepo(catalogueFile));

  writeJsonAtomic(path.join(REPORT_DIR, 'asset-metrics.json'), {
    generatedAt,
    toolchain,
    budgetBytes: DOWNLOAD_BUDGET_BYTES,
    totals: {
      sourceBytes: totalSourceBytes,
      runtimeBytes: totalRuntimeBytes,
      triangles: totalTriangles,
      assets: accepted.length,
    },
    assets: accepted.map((entry) => ({
      id: entry.id,
      status: entry.status,
      category: entry.category,
      licenseId: entry.source.licenseId,
      sourceBytes: entry.metrics.sourceBytes ?? null,
      runtimeBytes: entry.runtime.bytes,
      triangles: entry.metrics.triangles,
      primitives: entry.metrics.primitives,
      materials: entry.metrics.materials,
      textures: entry.metrics.textures,
      bounds: entry.metrics.bounds,
      requiredExtensions: entry.runtime.requiredExtensions,
      sourceHash: entry.source.sha256,
      runtimeHash: entry.runtime.sha256,
      previewFiles: entry.preview.files,
    })),
  });
  written.push(relativeToRepo(path.join(REPORT_DIR, 'asset-metrics.json')));

  const licenseRows = accepted.map((entry) => {
    const gate = licenseGate(entry, registry);
    return [
      `\`${entry.id}\``,
      entry.source.author,
      entry.source.licenseId,
      entry.source.browserDistribution,
      gate.allowed ? 'PASS' : `FAIL: ${gate.reasons.join('; ')}`,
      entry.source.attribution.length > 0 ? entry.source.attribution : '—',
      `[source](${entry.source.pageUrl})`,
    ];
  });
  const registryRows = Object.entries(registry.licenses).map(([id, license]) => [
    id,
    license.name,
    license.redistribution.browserEmbedding,
    license.redistribution.standaloneRedistribution,
    license.requiresAttribution ? 'yes' : 'no',
    `[text](${license.url})`,
  ]);
  const licenseAudit = [
    '# R03 license and provenance audit',
    '',
    `Generated ${generatedAt}. This is a practical screening record, not a legal opinion.`,
    '',
    '## Registry',
    '',
    table(['ID', 'Name', 'Browser embedding', 'Standalone redistribution', 'Attribution', 'License text'], registryRows),
    '',
    '## Per-asset gate',
    '',
    table(['Asset', 'Author', 'License', 'Browser distribution', 'Gate', 'Required credit', 'Provenance'], licenseRows),
    '',
    '## Source hashes',
    '',
    table(
      ['Asset', 'Bundle SHA-256', 'Runtime SHA-256', 'Files'],
      accepted.map((entry) => [
        `\`${entry.id}\``,
        `\`${entry.source.sha256}\``,
        entry.runtime.sha256 === null ? '—' : `\`${entry.runtime.sha256}\``,
        String(entry.source.sourceFiles.length),
      ]),
    ),
    '',
    '## Distribution notes',
    '',
    '- Only CC0-1.0 and CC-BY-4.0 entries are eligible for browser embedding.',
    '- CC BY 4.0 entries require the attribution recorded above; the generated `docs/CREDITS.md` is the ship list.',
    '- No asset is `approved-for-production`; visual approval remains with the owner.',
    '- Custom licenses (for example Khronos `LicenseRef-3DRT-Testing`) are rejected rather than treated as free.',
    '',
  ].join('\n');
  const auditFile = path.join(REPORT_DIR, 'license-audit.md');
  writeTextAtomic(auditFile, licenseAudit);
  written.push(relativeToRepo(auditFile));

  const rejected = candidates.candidates.filter((candidate) => candidate.status !== 'accepted');
  const rejectedMd = [
    '# R03 rejected and blocked candidates',
    '',
    `Generated ${generatedAt}. Research leads are not authorization.`,
    '',
    table(
      ['Candidate', 'Title', 'Status', 'Reason'],
      rejected
        .sort((left, right) => left.id.localeCompare(right.id))
        .map((candidate) => [`\`${candidate.id}\``, candidate.title, candidate.status, candidate.notes]),
    ),
    '',
  ].join('\n');
  const rejectedFile = path.join(REPORT_DIR, 'rejected-assets.md');
  writeTextAtomic(rejectedFile, rejectedMd);
  written.push(relativeToRepo(rejectedFile));

  const gapsFile = path.join(REPORT_DIR, 'phase-b-asset-gaps.md');
  writeTextAtomic(gapsFile, buildGapReport(manifest, generatedAt));
  written.push(relativeToRepo(gapsFile));

  const creditsFile = path.join(REPO_ROOT_DOCS, 'CREDITS.md');
  ensureDir(path.dirname(creditsFile));
  writeTextAtomic(creditsFile, generateCredits(manifest, registry));
  written.push(relativeToRepo(creditsFile));

  return written;
}

function buildGapReport(manifest: AssetsManifest, generatedAt: string): string {
  const promoted = manifest.assets.filter((entry) => isPromoted(entry.status) || entry.status === 'validated');
  const byCategory = (category: string): string[] =>
    promoted.filter((entry) => entry.category === category).map((entry) => `\`${entry.id}\``);
  return [
    '# Phase B asset gaps',
    '',
    `Generated ${generatedAt}. Coverage is what the manifest actually contains; it is not a promise about the final town.`,
    '',
    '## Material study coverage',
    '',
    table(
      ['Category', 'Available IDs'],
      ['interior', 'architecture', 'street', 'nature', 'coastal', 'material', 'character'].map((category) => [
        category,
        byCategory(category).join(', ') || 'none',
      ]),
    ),
    '',
    '## Real-map needs',
    '',
    table(
      ['Map', 'Covered now', 'Gap for Phase B'],
      [
        [
          'Home',
          'Bed frame, chair, table, shelf, book set, desk lamp, potted plant, roller-shutter window',
          'Wardrobe, curtains, wall/ceiling light fixture, tatami/floor material, kitchen props; room shells are procedural.',
        ],
        [
          'Town Square',
          'Utility poles, bench, street lamp, trash can, chain-link fence, planter, hydrant, traffic cone, commercial cooler',
          'Japanese storefront/house modules, awning, vending machine, bicycle, hanging sign, overhead wires (procedural allowed). No CC0/CC-BY Japanese architecture pack had a verified direct GLB download; paid/itch.io packs were rejected rather than acquired.',
        ],
        [
          'Beach',
          'Wooden pier module, rock, weed/grass, tree silhouette',
          'Parasol, beach bench, coastal barrier, stall, sand terrain and water (procedural later).',
        ],
        [
          'Library',
          'Bookshelf and book set',
          'Reading tables, chairs, counter, paper/lamps, shelving variants.',
        ],
        [
          'Hotel',
          'Bed, chair, table, lamp, plant',
          'Reception desk, key rack, corridor props, signage.',
        ],
        [
          'Arcade',
          'none',
          'Cabinets, stools, prize shelf, neon signage — specialty props still missing.',
        ],
        [
          'Rooftop',
          'none',
          'Water tank, railing, AC units, laundry poles, roof material.',
        ],
      ],
    ),
    '',
    '## Reusable families',
    '',
    '- Poly Haven props share a realistic, fine-detail material language; they need restrained PBR tinting and scale review before they read as one stylized town.',
    '- Khronos sample assets are technically useful (quantization, meshopt, sheen/variants) but are not a visual family. Keep them as prototype fixtures and extension tests.',
    '',
    '## Deliberate non-goals',
    '',
    '- No Blender/VRoid GUI, no character rig retargeting, no final ocean/weather, no full town production.',
    '- Terrain, water, roofs and wires are procedural in Phase B; do not acquire scanned terrain.',
    '',
  ].join('\n');
}
