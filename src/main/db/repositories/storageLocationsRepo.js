'use strict';

const crypto = require('crypto');

const DEFAULT_LOCATIONS = ['Wallet', 'Cash Box', 'Cupboard', 'Other'];

class StorageLocationsRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  ensureDefaults() {
    const existing = this.db.query('SELECT COUNT(*) AS c FROM storage_locations')[0]?.c || 0;
    if (existing > 0) return;

    const now = Date.now();
    this.db.db.run('BEGIN IMMEDIATE;');
    try {
      for (const name of DEFAULT_LOCATIONS) {
        this.db.db.run(
          `INSERT OR IGNORE INTO storage_locations (id, name, account_id, is_default, is_archived, created_at)
           VALUES (?, ?, NULL, 1, 0, ?)`,
          [crypto.randomUUID(), name, now]
        );
      }
      this.db.db.run('COMMIT;');
    } catch (err) {
      try { this.db.db.run('ROLLBACK;'); } catch {}
      throw err;
    }
  }

  list({ includeArchived = true } = {}) {
    this.ensureDefaults();
    const sql = includeArchived
      ? 'SELECT * FROM storage_locations ORDER BY is_archived ASC, is_default DESC, name ASC'
      : 'SELECT * FROM storage_locations WHERE is_archived = 0 ORDER BY is_default DESC, name ASC';
    return this.db.query(sql);
  }

  getById(id) {
    return this.db.query('SELECT * FROM storage_locations WHERE id = ?', [id])[0] || null;
  }

  async create({ name, accountId = null }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    await this.db.mutate((db) => {
      db.run(
        `INSERT INTO storage_locations (id, name, account_id, is_default, is_archived, created_at)
         VALUES (?, ?, ?, 0, 0, ?)`,
        [id, name.trim(), accountId, now]
      );
    });
    return this.getById(id);
  }

  async update(id, { name, accountId }) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Storage location not found');
    await this.db.mutate((db) => {
      db.run('UPDATE storage_locations SET name = ?, account_id = ? WHERE id = ?', [
        name !== undefined ? name.trim() : existing.name,
        accountId !== undefined ? accountId : existing.account_id,
        id,
      ]);
    });
    return this.getById(id);
  }

  async setArchived(id, isArchived) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Storage location not found');
    await this.db.mutate((db) => {
      db.run('UPDATE storage_locations SET is_archived = ? WHERE id = ?', [isArchived ? 1 : 0, id]);
    });
    return this.getById(id);
  }
}

module.exports = { StorageLocationsRepository, DEFAULT_LOCATIONS };
