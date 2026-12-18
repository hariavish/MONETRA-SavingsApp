'use strict';

const crypto = require('crypto');

class TagsRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  list() {
    return this.db.query('SELECT * FROM tags ORDER BY name ASC');
  }

  getById(id) {
    return this.db.query('SELECT * FROM tags WHERE id = ?', [id])[0] || null;
  }

  async create({ name, color = null }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    await this.db.mutate((db) => {
      db.run('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)', [
        id,
        name.trim(),
        color,
        now,
      ]);
    });
    return this.getById(id);
  }

  async update(id, { name, color }) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Tag not found');
    await this.db.mutate((db) => {
      db.run('UPDATE tags SET name = ?, color = ? WHERE id = ?', [
        name !== undefined ? name.trim() : existing.name,
        color !== undefined ? color : existing.color,
        id,
      ]);
    });
    return this.getById(id);
  }

  async deleteIfUnused(id) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Tag not found');
    await this.db.mutate((db) => {
      db.run('DELETE FROM tags WHERE id = ?', [id]);
    });
    return { deleted: true, id };
  }
}

module.exports = { TagsRepository };
