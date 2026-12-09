import { describe, expect, it } from 'vitest';
import { ContentError, loadContent } from '@data/content/catalog';
import { createCatalog, createLegacyGame, readContentFiles, stableJson } from '../../application/r02/support/parity';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('R02.01 content catalog parity', () => {
  it('builds the same index, order and derived map data as DataStore', () => {
    const legacy = createLegacyGame();
    const catalog = createCatalog();
    expect(catalog.heroineIds).toEqual(legacy.TS.Data.heroineIds);
    expect(catalog.endings.map((ending) => ending.id)).toEqual(
      legacy.TS.Data.endings.map((ending) => ending.id as string),
    );
    expect(stableJson(catalog.characters)).toBe(stableJson(legacy.TS.Data.characters));
    expect(stableJson(catalog.dialogues)).toBe(stableJson(legacy.TS.Data.dialogues));
    expect(stableJson(catalog.events)).toBe(stableJson(legacy.TS.Data.events));
    expect(stableJson(catalog.items)).toBe(stableJson(legacy.TS.Data.items));
    expect(stableJson(catalog.schedules)).toBe(stableJson(legacy.TS.Data.schedules));
    expect(stableJson(catalog.maps)).toBe(stableJson(legacy.TS.Data.maps));
    expect(stableJson(catalog.endings)).toBe(stableJson(legacy.TS.Data.endings));
    expect(stableJson(catalog.journal)).toBe(stableJson(legacy.TS.Data.journal as Record<string, unknown>));
    expect(stableJson(catalog.activities)).toBe(stableJson(legacy.TS.Data.activities as Record<string, unknown>));
    expect(stableJson(catalog.shops)).toBe(stableJson(legacy.TS.Data.shops as Record<string, unknown>));
    legacy.dispose();
  });

  it('registers identical default strings and the vi table', () => {
    const legacy = createLegacyGame();
    const catalog = createCatalog();
    expect(stableJson(catalog.localization['defaults'])).toBe(stableJson(legacy.TS.Strings['defaults']));
    expect(stableJson(catalog.localization['tables'])).toBe(stableJson(legacy.TS.Strings['tables']));
    expect(catalog.localization.languages()).toEqual(legacy.TS.Strings.languages());
    legacy.dispose();
  });

  it('normalizes villagers without losing members or thresholds', () => {
    const legacy = createLegacyGame();
    const catalog = createCatalog();
    const raw = legacy.TS.Data.villagers;
    expect(catalog.villagers.levels).toEqual(raw['levels']);
    expect(catalog.villagers.levelNames).toEqual(raw['levelNames']);
    const memberIds = Object.keys(catalog.villagers.members).sort();
    const legacyIds = Object.keys(raw).filter((key) => key !== 'levels' && key !== 'levelNames').sort();
    expect(memberIds).toEqual(legacyIds);
    legacy.dispose();
  });

  it('does not mutate the input bundle and keeps authored text byte-identical', () => {
    const files = readContentFiles();
    const before = clone(files);
    const { catalog } = loadContent(files);
    expect(stableJson(files)).toBe(stableJson(before));
    const rawDialogue = before['dialogue/mira_talk.json'] as Record<
      string,
      { nodes?: Record<string, { text?: string }> }
    >;
    expect(catalog.dialogues['mira_talk_1a']?.nodes?.['a1']?.text).toBe(
      rawDialogue['mira_talk_1a']?.nodes?.['a1']?.text,
    );
    expect(catalog.maps['home']?.w).toBe((catalog.maps['home']?.rows[0] ?? '').length);
    expect(catalog.maps['home']?.solid?.length).toBe(catalog.maps['home']?.rows.length);
  });

  it('rejects duplicate ids and malformed records with diagnostics', () => {
    const files = readContentFiles();
    const duplicated = clone(files) as Record<string, unknown>;
    duplicateDialogue(duplicated);
    expect(() => loadContent(duplicated)).toThrowError(ContentError);

    const malformed = clone(files) as Record<string, unknown>;
    delete (malformed['maps/home.json'] as Record<string, unknown>)['rows'];
    expect(() => loadContent(malformed)).toThrow(/has no rows/);
  });

  it('reports unknown folders as diagnostics, not failures', () => {
    const files = clone(readContentFiles()) as Record<string, unknown>;
    files['unexpected/thing.json'] = { id: 'thing' };
    const result = loadContent(files);
    expect(result.diagnostics.some((line) => line.includes('unknown folder'))).toBe(true);
  });
});

function duplicateDialogue(files: Record<string, unknown>): void {
  const source = files['dialogue/mira_talk.json'];
  if (!source || typeof source !== 'object') throw new Error('fixture missing');
  const graph = (source as Record<string, unknown>)['mira_talk_1a'];
  files['dialogue/zz_duplicate.json'] = { mira_talk_1a: JSON.parse(JSON.stringify(graph)) };
}
