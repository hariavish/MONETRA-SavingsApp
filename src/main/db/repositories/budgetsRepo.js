'use strict';

const crypto = require('crypto');

class BudgetsRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  list({ monthKey = null, includeArchived = false } = {}) {
    const clauses = [];
    const params = [];

    if (!includeArchived) {
      clauses.push('is_archived = 0');
    }
    if (monthKey) {
      clauses.push('month_key = ?');
      params.push(monthKey);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.query(
      `SELECT * FROM budgets ${where} ORDER BY month_key DESC, is_archived ASC, category_id IS NOT NULL ASC, created_at ASC`,
      params
    );
  }

  getById(id) {
    return this.db.query('SELECT * FROM budgets WHERE id = ?', [id])[0] || null;
  }

  findActiveByScope(categoryId, monthKey) {
    if (categoryId === null) {
      return (
        this.db.query(
          'SELECT * FROM budgets WHERE category_id IS NULL AND month_key = ? AND is_archived = 0',
          [monthKey]
        )[0] || null
      );
    }
    return (
      this.db.query(
        'SELECT * FROM budgets WHERE category_id = ? AND month_key = ? AND is_archived = 0',
        [categoryId, monthKey]
      )[0] || null
    );
  }

  async upsert({ categoryId = null, monthKey, limitPaise }) {
    const existing = this.findActiveByScope(categoryId, monthKey);
    const now = Date.now();
    if (existing) {
      await this.db.mutate((db) => {
        db.run('UPDATE budgets SET limit_paise = ?, updated_at = ? WHERE id = ? AND is_archived = 0', [
          limitPaise,
          now,
          existing.id,
        ]);
      });
      return this.getById(existing.id);
    }

    const id = crypto.randomUUID();
    await this.db.mutate((db) => {
      db.run(
        `INSERT INTO budgets (id, category_id, month_key, limit_paise, is_archived, archived_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, NULL, ?, ?)`,
        [id, categoryId, monthKey, limitPaise, now, now]
      );
    });
    return this.getById(id);
  }

  async archiveById(id) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Budget not found');
    if (existing.is_archived) throw new Error('Budget is already archived');

    const now = Date.now();
    await this.db.mutate((db) => {
      db.run(
        'UPDATE budgets SET is_archived = 1, archived_at = ?, updated_at = ? WHERE id = ? AND is_archived = 0',
        [now, now, id]
      );
    });
    return this.getById(id);
  }
}

module.exports = { BudgetsRepository };
