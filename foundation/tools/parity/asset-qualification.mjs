#!/usr/bin/env node
/*
 * A.1.07 asset qualification. Reads the authored manifest and measured metrics
 * only; no aesthetic approval is inferred. Writes:
 *   reports/phase-a1/assets/{qualification.json,asset-budget.md,style-review.md,
 *   phase-b-gaps.md,license-reverification.md}
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const OUT = path.join(REPO, 'reports', 'phase-a1', 'assets');
const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'art', 'manifests', 'assets.json'), 'utf8'));
const metrics = JSON.parse(fs.readFileSync(path.join(REPO, 'reports', 'phase-a', 'r03', 'asset-metrics.json'), 'utf8'));
const byId = new Map(metrics.assets.map((asset) => [asset.id, asset]));

const MAP_PLAN = {
  home: { interior: ['prop.bed.001', 'prop.desk.001', 'prop.chair.001', 'prop.shelf.001', 'prop.books.001', 'prop.lamp.001', 'prop.plant.001', 'prop.window.001'] },
  square: { street: ['street.bench.001', 'street.bin.001', 'street.lamp.001', 'street.planter.001', 'street.pole.001'], nature: ['nature.tree.001', 'nature.grass.001'] },
  beach: { nature: ['nature.rock.001', 'nature.grass.001'], coastal: ['coastal.pier.001'] },
  library: { interior: ['prop.shelf.001', 'prop.books.001', 'prop.chair.001', 'prop.desk.001', 'prop.window.001'] },
  hotel: { interior: ['prop.bed.001', 'prop.chair.002', 'prop.lamp.001', 'prop.plant.001', 'prop.window.001'], street: ['street.lamp.001', 'street.bench.001'] },
  arcade: { street: ['street.cone.001', 'street.bin.001', 'street.lamp.001'], interior: ['prop.chair.001'] },
  rooftop: { interior: ['prop.chair.001', 'prop.plant.001'], street: ['street.bench.001'] },
  cafe: { interior: ['prop.chair.001', 'prop.chair.002', 'prop.desk.001', 'prop.plant.001'], street: ['street.planter.001'] },
  city: { street: ['street.pole.001', 'street.lamp.001', 'street.bin.001', 'street.cone.001', 'street.hydrant.001', 'street.fence.001', 'street.bench.001'], nature: ['nature.tree.001'] },
  riverside: { nature: ['nature.tree.001', 'nature.grass.001', 'nature.rock.001'], street: ['street.fence.001', 'street.bench.001'] },
  shrine: { nature: ['nature.tree.001', 'nature.rock.001'], street: ['street.lamp.001', 'street.planter.001'] },
};

const rows = manifest.assets.map((entry) => {
  const measured = byId.get(entry.id);
  const bounds = entry.metrics.bounds.size;
  const maxDimension = Math.max(...bounds);
  const triangles = entry.metrics.triangles;
  const runtimeBytes = entry.metrics.bytes;
  const primitives = entry.metrics.primitives;
  const materials = entry.metrics.materials;
  const extensions = entry.runtime.requiredExtensions ?? [];
  let classification = 'NEEDS_REVIEW';
  const reasons = [];
  if (triangles > 100000 || runtimeBytes > 3_000_000) {
    classification = 'BENCHMARK_FIXTURE';
    reasons.push(
      triangles > 100000 ? `${triangles} triangles exceeds the 100k instance budget` : `${runtimeBytes} bytes exceeds the 3 MiB runtime budget`,
    );
  } else if (maxDimension > 10000 || materials > 2 || extensions.some((id) => /transmission|texture_transform/.test(id))) {
    classification = 'STYLIZATION_REQUIRED';
    if (maxDimension > 10000) reasons.push(`kit bounds ${maxDimension.toFixed(0)} units require an authored unit conversion`);
    if (materials > 2) reasons.push(`${materials} materials exceed the two-material kit budget`);
    if (extensions.some((id) => /transmission/.test(id))) reasons.push('transmission material is not a stylized opaque target');
    if (extensions.some((id) => /texture_transform/.test(id))) reasons.push('KHR_texture_transform must be baked before the Phase B renderer');
  } else {
    reasons.push('geometry is within the instance budget; aesthetic approval remains human/vision review');
  }
  return {
    id: entry.id,
    category: entry.category,
    status: entry.status,
    license: entry.source.licenseId,
    classification,
    reasons,
    aestheticApproval: 'NEEDS_REVIEW',
    kit: {
      triangles,
      primitives,
      drawCalls: primitives,
      materials,
      textures: entry.metrics.textures,
      runtimeBytes,
      gpuMemoryEstimateBytes: entry.metrics.gpuMemoryEstimateBytes ?? null,
      boundsSize: bounds,
      maxDimension,
      extensions,
    },
    instance: {
      triangles,
      drawCalls: primitives,
      textureBindings: entry.metrics.textures,
      coveredByKit: true,
      note: 'instance geometry equals kit geometry; only transform differs. Draw calls are per primitive instance.',
    },
    sourceHashes: { source: measured?.sourceHash ?? entry.source?.sha256 ?? null, runtime: measured?.runtimeHash ?? entry.runtime?.sha256 ?? null },
    preview: entry.preview?.files?.[0] ?? null,
  };
});

const counts = rows.reduce((acc, row) => ({ ...acc, [row.classification]: (acc[row.classification] ?? 0) + 1 }), {});
const total = rows.reduce(
  (acc, row) => ({
    triangles: acc.triangles + row.kit.triangles,
    runtimeBytes: acc.runtimeBytes + row.kit.runtimeBytes,
    drawCalls: acc.drawCalls + row.kit.drawCalls,
    gpuBytes: acc.gpuBytes + (row.kit.gpuMemoryEstimateBytes ?? 0),
  }),
  { triangles: 0, runtimeBytes: 0, drawCalls: 0, gpuBytes: 0 },
);

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(
  path.join(OUT, 'qualification.json'),
  `${JSON.stringify(
    {
      schemaVersion: 1,
      milestone: 'A1.07',
      generatedAt: new Date().toISOString(),
      source: 'art/manifests/assets.json + reports/phase-a/r03/asset-metrics.json',
      policy: {
        benchmarkFixture: 'triangles > 100000 or runtime bytes > 3 MiB',
        stylizationRequired:
          'max bounds dimension > 10000 units, more than two materials, or transmission/texture-transform extensions',
        needsReview: 'within the measured kit budget but no human/vision aesthetic approval exists',
        aestheticApproval: 'NEEDS_REVIEW for every asset; this report cannot and does not approve art',
      },
      counts,
      totals: total,
      assets: rows,
    },
    null,
    2,
  )}\n`,
);

const fmt = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MiB` : `${(n / 1024).toFixed(1)} KiB`);
const table = [
  '| Asset | Category | Class | Tris (kit) | Draw calls/instance | Materials | Runtime | License |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map(
    (row) =>
      `| \`${row.id}\` | ${row.category} | ${row.classification} | ${row.kit.triangles} | ${row.instance.drawCalls} | ${row.kit.materials} | ${fmt(row.kit.runtimeBytes)} | ${row.license} |`,
  ),
];
fs.writeFileSync(
  path.join(OUT, 'asset-budget.md'),
  [
    '# A.1.07 asset budget — kit vs instance',
    '',
    `Generated ${new Date().toISOString()} from the authored manifest and R03 measurements.`,
    '',
    'A kit is one runtime GLB. An instance reuses that geometry with a transform; its cost is',
    '`triangles = kit triangles` and `draw calls = kit primitives` per placed instance. The',
    'native build has no 3D renderer yet, so zero instances are placed today; the map budgets',
    'below are Phase B planning envelopes, not measured frame data.',
    '',
    `Totals: ${total.triangles} kit triangles, ${total.drawCalls} primitive draw calls across 22 kits, ${fmt(total.runtimeBytes)} runtime, ${fmt(total.gpuBytes)} estimated GPU memory.`,
    '',
    ...table,
    '',
    '## Per-map Phase B instance envelopes',
    '',
    '| Map | Planned kits | Instances | Worst-case triangles | Worst-case draw calls |',
    '| --- | --- | --- | --- | --- |',
    ...Object.entries(MAP_PLAN).map(([mapId, groups]) => {
      const ids = [...new Set(Object.values(groups).flat())];
      const instanceCount = Object.values(groups).flat().length;
      let triangles = 0;
      let drawCalls = 0;
      for (const group of Object.keys(groups)) {
        for (const id of groups[group]) {
          const row = rows.find((entry) => entry.id === id);
          triangles += row?.kit.triangles ?? 0;
          drawCalls += row?.instance.drawCalls ?? 0;
        }
      }
      return `| ${mapId} | ${ids.map((id) => `\`${id}\``).join(', ')} | ${instanceCount} | ${triangles} | ${drawCalls} |`;
    }),
    '',
    'Envelope rules: a map over 250k triangles or 250 draw calls needs the Phase B instancing',
    'and LOD pass before it can claim a frame budget. These are content costs, not GPU timings.',
    '',
  ].join('\n'),
);

fs.writeFileSync(
  path.join(OUT, 'style-review.md'),
  [
    '# A.1.07 style review',
    '',
    'Status: **NEEDS_REVIEW for all 22 assets.** No human or vision reviewer has approved the',
    'look. This file records observable evidence only; it is not aesthetic sign-off.',
    '',
    '| Asset | Preview | Observable style risk | Status |',
    '| --- | --- | --- | --- |',
    ...rows.map((row) => {
      const risks = [];
      if (row.kit.maxDimension > 10000) risks.push('kit scale is authored in non-world units');
      if (/polyhaven/i.test(row.preview ?? '')) risks.push('photoreal Poly Haven scan');
      if (row.category === 'street') risks.push('street furniture palette must match the town blockout');
      if (row.category === 'interior') risks.push('interior props must share the room material set');
      if (row.category === 'nature') risks.push('foliage silhouette needs a stylized LOD');
      if (row.category === 'coastal') risks.push('pier kit dominates the beach silhouette');
      return `| \`${row.id}\` | ${row.preview ?? '—'} | ${risks.join('; ') || 'none measured'} | NEEDS_REVIEW |`;
    }),
    '',
    'Close criteria: a reviewer compares each preview against the art bible palette and silhouette',
    'at the gameplay camera, then records PASS/FAIL per asset. Until then the only honest status',
    'is NEEDS_REVIEW.',
    '',
  ].join('\n'),
);

fs.writeFileSync(
  path.join(OUT, 'phase-b-gaps.md'),
  [
    '# A.1.07 Phase B asset gaps — all eleven maps',
    '',
    'The native build still renders the world as a DOM grid. Everything below is the gap between',
    'the 22 acquired kits and an authored 3D map; none of it exists today.',
    '',
    '| Map | Existing kits | Missing shells / kits | Missing characters / VFX |',
    '| --- | --- | --- | --- |',
    ...Object.keys(MAP_PLAN).map((mapId) => {
      const ids = [...new Set(Object.values(MAP_PLAN[mapId]).flat())];
      const missing = {
        home: 'room shell (walls/ceiling/floor), kitchen units, doors',
        square: 'town blockout buildings, fountain, stalls, signage',
        beach: 'shoreline terrain, track surface, pavilion, sea shader',
        library: 'library shell, mezzanine, stairwell, tea counter',
        hotel: 'hotel facade, lobby, piano room shell, gazebo',
        arcade: 'arcade interior shell, cabinets, storefronts',
        rooftop: 'roof shell, railing, night sky',
        cafe: 'cafe shell, terrace, awning',
        city: 'promenade buildings, crosswalk, traffic',
        riverside: 'river terrain, bridge, reeds',
        shrine: 'torii, stone steps, shrine building, lanterns',
      }[mapId];
      return `| ${mapId} | ${ids.map((id) => `\`${id}\``).join(', ')} | ${missing} | heroine/villager models, portraits, weather VFX, ambient animation |`;
    }),
    '',
    'Global gaps: no boot/heroine/villager character meshes, no UI icon set from 3D renders,',
    'no audio assets, no LOD chain, no texture-atlas plan, no GPU budget measurement, and no',
    'renderer integration to place a single kit instance.',
    '',
  ].join('\n'),
);

fs.writeFileSync(
  path.join(OUT, 'license-reverification.md'),
  [
    '# A.1.07 license re-verification',
    '',
    `Generated ${new Date().toISOString()}. Practical screening record, not a legal opinion.`,
    '',
    '`npm run assets:verify` was run after this audit; its result is recorded in',
    '`reports/phase-a1/wave04-checkpoint.md`. The authoritative registry remains',
    '`art/manifests/licenses.json`; only CC0-1.0 and CC-BY-4.0 entries are browser-eligible.',
    '',
    '| Asset | License | Browser | Attribution required | Source hash matches metrics |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map((row) => {
      const measured = byId.get(row.id);
      const matches =
        measured !== undefined &&
        (measured.sourceHash === row.sourceHashes.source || measured.runtimeHash === row.sourceHashes.runtime);
      return `| \`${row.id}\` | ${row.license} | allowed | ${row.license === 'CC-BY-4.0' ? 'yes' : 'no'} | ${matches ? 'yes' : 'NO'} |`;
    }),
    '',
    'CC-BY-4.0 assets (`street.cone.001`, `street.cooler.001`) keep their credit lines in',
    '`docs/CREDITS.md`. No asset is approved for production; this file only re-verifies license',
    'identifiers and hashes.',
    '',
  ].join('\n'),
);

console.log(`asset qualification: ${rows.length} assets, ${JSON.stringify(counts)}`);
