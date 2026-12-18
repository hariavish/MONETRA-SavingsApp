'use strict';

const crypto = require('crypto');

class GoalsRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  list({ includeArchived = true } = {}) {
    const sql = includeArchived
      ? 'SELECT * FROM savings_goals ORDER BY is_archived ASC, created_at ASC'
      : 'SELECT * FROM savings_goals WHERE is_archived = 0 ORDER BY created_at ASC';
    return this.db.query(sql);
  }

  getById(id) {
    return this.db.query('SELECT * FROM savings_goals WHERE id = ?', [id])[0] || null;
  }

  async create({ name, targetPaise, deadlineAt = null, color = null }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    await this.db.mutate((db) => {
      db.run(
        `INSERT INTO savings_goals (id, name, target_paise, deadline_at, color, is_archived, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
        [id, name.trim(), targetPaise, deadlineAt, color, now]
      );
    });
    return this.getById(id);
  }

  async update(id, { name, targetPaise, deadlineAt, color }) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Savings goal not found');
    await this.db.mutate((db) => {
      db.run(
        'UPDATE savings_goals SET name = ?, target_paise = ?, deadline_at = ?, color = ? WHERE id = ?',
        [
          name !== undefined ? name.trim() : existing.name,
          targetPaise !== undefined ? targetPaise : existing.target_paise,
          deadlineAt !== undefined ? deadlineAt : existing.deadline_at,
          color !== undefined ? color : existing.color,
          id,
        ]
      );
    });
    return this.getById(id);
  }

  async setArchived(id, isArchived) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Savings goal not found');
    await this.db.mutate((db) => {
      db.run('UPDATE savings_goals SET is_archived = ? WHERE id = ?', [isArchived ? 1 : 0, id]);
    });
    return this.getById(id);
  }
}

module.exports = { GoalsRepository };
