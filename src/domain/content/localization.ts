/**
 * Localisation layer, ported from `js/core/Strings.js`.
 *
 * English text authored in content is registered as the default for a key; a
 * language table (`data/strings/vi.json`) overrides it. Unknown keys resolve to
 * the caller's fallback, then to `[key]`, never throwing.
 */
export class Localization {
  private defaults: Record<string, string> = Object.create(null) as Record<string, string>;
  private tables: Record<string, Record<string, string>> = Object.create(null) as Record<
    string,
    Record<string, string>
  >;
  private current = 'en';

  get lang(): string {
    return this.current;
  }

  register(key: string, text: string | null | undefined): void {
    if (text === undefined || text === null) return;
    this.defaults[key] = text;
  }

  loadTable(lang: string, table: Readonly<Record<string, string>>): void {
    this.tables[lang] = Object.assign(this.tables[lang] ?? {}, table);
  }

  languages(): string[] {
    return ['en'].concat(Object.keys(this.tables).filter((lang) => lang !== 'en'));
  }

  setLang(lang: string): void {
    this.current = lang;
  }

  has(key: string): boolean {
    return key in this.defaults;
  }

  get(key: string, fallback?: string): string {
    const table = this.tables[this.current];
    if (table && table[key] !== undefined) return table[key];
    if (this.defaults[key] !== undefined) return this.defaults[key];
    return fallback !== undefined ? fallback : '[' + key + ']';
  }

  reset(): void {
    this.defaults = Object.create(null) as Record<string, string>;
    this.tables = Object.create(null) as Record<string, Record<string, string>>;
    this.current = 'en';
  }
}
