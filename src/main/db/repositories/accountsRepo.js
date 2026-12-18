'use strict';

const crypto = require('crypto');

class AccountsRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  list({ includeArchived = true } = {}) {
    const sql = includeArchived
      ? 'SELECT * FROM accounts ORDER BY is_archived ASC, created_at ASC'
      : 'SELECT * FROM accounts WHERE is_archived = 0 ORDER BY created_at ASC';
    return this.db.query(sql);
  }

  getById(id) {
    return this.db.query('SELECT * FROM accounts WHERE id = ?', [id])[0] || null;
  }

  async create({ name, type, openingBalancePaise = 0 }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    await this.db.mutate((db) => {
      db.run(
        `INSERT INTO accounts (id, name, type, opening_balance_paise, is_archived, created_at)
         VALUES (?, ?, ?, ?, 0, ?)`,
        [id, name.trim(), type, openingBalancePaise, now]
      );
    });
    return this.getById(id);
  }

  async update(id, { name, type }) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Account not found');
    await this.db.mutate((db) => {
      db.run('UPDATE accounts SET name = ?, type = ? WHERE id = ?', [
        name !== undefined ? name.trim() : existing.name,
        type !== undefined ? type : existing.type,
        id,
      ]);
    });
    return this.getById(id);
  }

  async setArchived(id, isArchived) {
    const existing = this.getById(id);
    if (!existing) throw new Error('Account not found');
    await this.db.mutate((db) => {
      db.run('UPDATE accounts SET is_archived = ? WHERE id = ?', [isArchived ? 1 : 0, id]);
    });
    return this.getById(id);
  }
}

module.exports = { AccountsRepository };
