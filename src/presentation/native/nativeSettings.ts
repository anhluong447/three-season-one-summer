/**
 * Native presentation preferences.
 *
 * Locale, text speed, graphics detail, preferred camera and audio levels are
 * presentation concerns: they never enter a save, the RNG or the clock. They
 * are persisted under their own key, separate from the gameplay save namespace,
 * so a settings write can never be mistaken for a save or touch legacy bytes.
 */

export type NativeSettings = {
  readonly locale: 'en' | 'vi';
  /** 0 slow, 1 normal, 2 fast, 3 instant. */
  readonly textSpeed: 0 | 1 | 2 | 3;
  /** Tile detail: HD-2D styled tiles or flat high-contrast tiles. */
  readonly graphics: 'hd2d' | '3d';
  /** Preferred camera when a new world surface is rendered. */
  readonly view: 'tp' | 'fp';
  readonly master: number;
  readonly music: number;
  readonly sfx: number;
};

export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const SETTINGS_STORAGE_KEY = 'threeSeasons.renaissance.settings';

export const DEFAULT_SETTINGS: NativeSettings = Object.freeze({
  locale: 'en',
  textSpeed: 2,
  graphics: 'hd2d',
  view: 'tp',
  master: 8,
  music: 7,
  sfx: 8,
});

function volume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(10, Math.round(value)));
}

function integerSpeed(value: unknown): 0 | 1 | 2 | 3 {
  return value === 0 || value === 1 || value === 2 || value === 3 ? value : DEFAULT_SETTINGS.textSpeed;
}

function language(value: unknown): 'en' | 'vi' {
  return value === 'vi' ? 'vi' : 'en';
}

function graphics(value: unknown): 'hd2d' | '3d' {
  return value === '3d' ? '3d' : 'hd2d';
}

function view(value: unknown): 'tp' | 'fp' {
  return value === 'fp' ? 'fp' : 'tp';
}

/** Sanitize untrusted persisted JSON into a complete settings object. */
export function normalizeSettings(raw: unknown): NativeSettings {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_SETTINGS;
  const record = raw as Record<string, unknown>;
  return Object.freeze({
    locale: language(record['locale']),
    textSpeed: integerSpeed(record['textSpeed']),
    graphics: graphics(record['graphics']),
    view: view(record['view']),
    master: volume(record['master'], DEFAULT_SETTINGS.master),
    music: volume(record['music'], DEFAULT_SETTINGS.music),
    sfx: volume(record['sfx'], DEFAULT_SETTINGS.sfx),
  });
}

export interface SettingsStore {
  readonly current: NativeSettings;
  update(patch: Partial<NativeSettings>): NativeSettings;
}

/**
 * Load once, then keep one immutable snapshot. A blocked or corrupt store
 * degrades to the defaults: preferences can never block boot or gameplay.
 */
export function createSettingsStore(storage: SettingsStorage): SettingsStore {
  let current = DEFAULT_SETTINGS;
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (raw !== null) current = normalizeSettings(JSON.parse(raw));
  } catch {
    current = DEFAULT_SETTINGS;
  }

  return {
    get current() {
      return current;
    },
    update(patch) {
      current = normalizeSettings({ ...current, ...patch });
      try {
        storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(current));
      } catch {
        // A denied settings write leaves the in-memory preference active.
      }
      return current;
    },
  };
}
