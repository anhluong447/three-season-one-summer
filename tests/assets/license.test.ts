import { describe, expect, it } from 'vitest';
import { approveForPrototype } from '../../foundation/tools/assets/pipeline.ts';
import { licenseGate, type AssetEntry } from '../../foundation/tools/assets/model.ts';
import { validateGlb } from '../../foundation/tools/assets/gltf.ts';
import { fixtureGlb, makeEntry, registry } from './support.ts';

function previewed(entry: AssetEntry): AssetEntry {
  entry.status = 'previewed';
  entry.validation = { validator: 'fixture', errors: 0, warnings: 0, infos: 0, messages: [] };
  return entry;
}

describe('license gate', () => {
  it('allows CC0 without attribution', () => {
    expect(licenseGate(makeEntry({ status: 'validated' }), registry()).allowed).toBe(true);
  });

  it('requires attribution for CC BY', () => {
    const missing = licenseGate(makeEntry({ licenseId: 'CC-BY-4.0', attribution: '' }), registry());
    expect(missing.allowed).toBe(false);
    expect(missing.reasons.join(' ')).toMatch(/requires attribution/i);
    const present = licenseGate(makeEntry({ licenseId: 'CC-BY-4.0', attribution: 'Author, CC BY 4.0' }), registry());
    expect(present.allowed).toBe(true);
  });

  it('rejects an unknown license', () => {
    const gate = licenseGate(makeEntry({ licenseId: 'MIT' }), registry());
    expect(gate.allowed).toBe(false);
    expect(gate.reasons.join(' ')).toContain('unknown license');
  });

  it('rejects a license that forbids browser embedding', () => {
    const gate = licenseGate(makeEntry({ licenseId: 'LicenseRef-Proprietary', attribution: 'Author' }), registry());
    expect(gate.allowed).toBe(false);
    expect(gate.reasons.join(' ')).toContain('prohibited');
  });

  it('rejects an entry whose own distribution decision defers the license', () => {
    const gate = licenseGate(makeEntry({ status: 'validated', browserDistribution: 'review-required' }), registry());
    expect(gate.allowed).toBe(false);
  });
});

describe('promotion gate', () => {
  it('promotes a valid previewed CC0 asset to prototype only', () => {
    const entry = previewed(makeEntry({ id: 'prop.valid.001' }));
    expect(approveForPrototype(entry, registry())).toEqual([]);
    expect(entry.status).toBe('approved-for-prototype');
  });

  it('does not promote a valid GLB whose license is unknown', async () => {
    const report = await validateGlb(await fixtureGlb(), 'fixture.glb');
    expect(report.errors).toBe(0);
    const entry = previewed(makeEntry({ id: 'prop.unknown.001', licenseId: 'CC0-UNKNOWN' }));
    const reasons = approveForPrototype(entry, registry());
    expect(reasons.join(' ')).toContain('unknown license');
    expect(entry.status).not.toBe('approved-for-prototype');
  });

  it('does not promote before preview capture', () => {
    const entry = makeEntry({ status: 'processed' });
    const reasons = approveForPrototype(entry, registry());
    expect(reasons.join(' ')).toContain('not previewed');
  });
});
