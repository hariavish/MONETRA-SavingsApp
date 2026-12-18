'use strict';

const crypto = require('crypto');

class CategoriesRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  list({ type = null, includeArchived = true } = {}) {
    const clauses = [];
    const params = [];
    if (type) {
      clauses.push('type = ?');
      params.push(type);
    }
    if (!includeArchived) {
      clauses.push('is_archived = 0');
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.query(
      `SELECT * FROM categories ${where} ORDER BY is_archived ASC, type ASC, name ASC`,
      params
    );
  }

  getById(id) {
    return this.db.query('SELECT * FROM categories WHERE id = ?', [id])[0] || null;
  }

  async create({ name, type, icon = null, color = null, isDefault = false }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    await this.db.mutate((db) => {
      db.run(
        `INSERT INTO categories (id, name, type, icon, color, is_default, is_archived, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
        [id, name.trim(), type, icon, color, isDefault ? 1 : 0, now]
      );
    });
    return this.getById(id);
  }

  async update(id, { name, icon, color }) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Category not found');
    await this.db.mutate((db) => {
      db.run('UPDATE categories SET name = ?, icon = ?, color = ? WHERE id = ?', [
        name !== undefined ? name.trim() : existing.name,
        icon !== undefined ? icon : existing.icon,
        color !== undefined ? color : existing.color,
        id,
      ]);
    });
    return this.getById(id);
  }

  async setArchived(id, isArchived) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Category not found');
    await this.db.mutate((db) => {
      db.run('UPDATE categories SET is_archived = ? WHERE id = ?', [isArchived ? 1 : 0, id]);
    });
    return this.getById(id);
  }
}

module.exports = { CategoriesRepository };
