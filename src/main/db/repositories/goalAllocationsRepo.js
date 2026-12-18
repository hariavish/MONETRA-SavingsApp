'use strict';

const crypto = require('crypto');

class GoalAllocationsRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  list({ goalId = null, accountId = null } = {}) {
    const clauses = [];
    const params = [];
    if (goalId) {
      clauses.push('goal_id = ?');
      params.push(goalId);
    }
    if (accountId) {
      clauses.push('account_id = ?');
      params.push(accountId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.query(
      `SELECT * FROM goal_allocations ${where} ORDER BY occurred_at DESC, created_at DESC`,
      params
    );
  }

  getById(id) {
    return this.db.query('SELECT * FROM goal_allocations WHERE id = ?', [id])[0] || null;
  }

  async create({ goalId, accountId, amountPaise, note = null, occurredAt = Date.now() }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    await this.db.mutate((db) => {
      db.run(
        `INSERT INTO goal_allocations (id, goal_id, account_id, amount_paise, note, occurred_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, goalId, accountId, amountPaise, note ? note.trim() : null, occurredAt, now]
      );
    });
    return this.getById(id);
  }

  sumByGoal() {
    const rows = this.db.query(
      'SELECT goal_id, COALESCE(SUM(amount_paise), 0) AS allocated_paise FROM goal_allocations GROUP BY goal_id'
    );
    const map = new Map();
    for (const r of rows) map.set(r.goal_id, r.allocated_paise);
    return map;
  }

  sumByAccount() {
    const rows = this.db.query(
      'SELECT account_id, COALESCE(SUM(amount_paise), 0) AS allocated_paise FROM goal_allocations GROUP BY account_id'
    );
    const map = new Map();
    for (const r of rows) map.set(r.account_id, r.allocated_paise);
    return map;
  }

  sumForGoalAndAccount(goalId, accountId) {
    const row = this.db.query(
      'SELECT COALESCE(SUM(amount_paise), 0) AS total FROM goal_allocations WHERE goal_id = ? AND account_id = ?',
      [goalId, accountId]
    )[0];
    return row ? row.total : 0;
  }
}

module.exports = { GoalAllocationsRepository };
