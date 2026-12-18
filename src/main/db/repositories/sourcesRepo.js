'use strict';

const crypto = require('crypto');

class SourcesRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  list({ includeArchived = true } = {}) {
    const sql = includeArchived
      ? 'SELECT * FROM sources ORDER BY is_archived ASC, name ASC'
      : 'SELECT * FROM sources WHERE is_archived = 0 ORDER BY name ASC';
    return this.db.query(sql);
  }

  getById(id) {
    return this.db.query('SELECT * FROM sources WHERE id = ?', [id])[0] || null;
  }

  async create({ name, defaultCategoryId = null }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    await this.db.mutate((db) => {
      db.run(
        `INSERT INTO sources (id, name, default_category_id, is_archived, created_at)
         VALUES (?, ?, ?, 0, ?)`,
        [id, name.trim(), defaultCategoryId, now]
      );
    });
    return this.getById(id);
  }

  async update(id, { name, defaultCategoryId }) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Source not found');
    await this.db.mutate((db) => {
      db.run('UPDATE sources SET name = ?, default_category_id = ? WHERE id = ?', [
        name !== undefined ? name.trim() : existing.name,
        defaultCategoryId !== undefined ? defaultCategoryId : existing.default_category_id,
        id,
      ]);
    });
    return this.getById(id);
  }

  async setArchived(id, isArchived) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Source not found');
    await this.db.mutate((db) => {
      db.run('UPDATE sources SET is_archived = ? WHERE id = ?', [isArchived ? 1 : 0, id]);
    });
    return this.getById(id);
  }
}

module.exports = { SourcesRepository };
