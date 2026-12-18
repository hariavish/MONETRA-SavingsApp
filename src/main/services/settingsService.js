'use strict';

const VALID_THEMES = Object.freeze([
  'sapphire',
  'obsidian',
  'arctic',
  'sand',
  'slate',
  'crimson',
  'forest',
  'dusk',
]);

const DEFAULT_SETTINGS = Object.freeze({
  theme: 'sapphire',
  userName: '',
  sidebarCollapsed: false,
});

class SettingsService {
  constructor(dbManager) {
    this.dbManager = dbManager;
  }

  _readRawMap() {
    const rows = this.dbManager.query('SELECT key, value_json FROM app_settings');
    const raw = {};
    for (const row of rows) {
      try {
        raw[row.key] = JSON.parse(row.value_json);
      } catch {}
    }
    return raw;
  }

  getAll() {
    const raw = this._readRawMap();
    const result = { ...DEFAULT_SETTINGS };

    for (const k of Object.keys(DEFAULT_SETTINGS)) {
      if (raw[k] !== undefined) {
        result[k] = raw[k];
      }
    }

    // If an existing installation only had the old factory default ('obsidian')
    // without an explicit user selection, migrate to the new blue default ('sapphire').
    if (result.theme === 'obsidian' && raw.theme_user_selected !== true) {
      result.theme = 'sapphire';
    }

    if (!VALID_THEMES.includes(result.theme)) {
      result.theme = DEFAULT_SETTINGS.theme;
    }
    return result;
  }

  async setMany(updates) {
    const current = this.getAll();
    const next = { ...current, ...updates };
    if (!VALID_THEMES.includes(next.theme)) {
      throw new Error(`Unsupported theme: ${next.theme}`);
    }

    await this.dbManager.mutate((db) => {
      for (const [k, v] of Object.entries(updates)) {
        if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k)) continue;
        db.run(
          `INSERT INTO app_settings (key, value_json) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
          [k, JSON.stringify(v)]
        );
      }
      if (updates.theme !== undefined) {
        db.run(
          `INSERT INTO app_settings (key, value_json) VALUES ('theme_user_selected', 'true')
           ON CONFLICT(key) DO UPDATE SET value_json = 'true'`
        );
      }
    });

    return this.getAll();
  }
}

module.exports = { SettingsService, VALID_THEMES, DEFAULT_SETTINGS };
