'use strict';

const crypto = require('crypto');

class ConcurrencyConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConcurrencyConflictError';
    this.code = 'CONCURRENCY_CONFLICT';
  }
}

class TransactionsRepository {
  constructor(dbManager) {
    this.db = dbManager;
  }

  _attachTags(rows) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(',');
    const tagRows = this.db.query(
      `SELECT tt.transaction_id, t.id, t.name, t.color
       FROM transaction_tags tt
       JOIN tags t ON t.id = tt.tag_id
       WHERE tt.transaction_id IN (${placeholders})`,
      ids
    );
    const byTx = new Map();
    for (const tr of tagRows) {
      if (!byTx.has(tr.transaction_id)) byTx.set(tr.transaction_id, []);
      byTx.get(tr.transaction_id).push({ id: tr.id, name: tr.name, color: tr.color });
    }
    return rows.map((r) => ({ ...r, tags: byTx.get(r.id) || [] }));
  }

  getById(id) {
    const rows = this.db.query('SELECT * FROM transactions WHERE id = ?', [id]);
    return rows.length ? this._attachTags(rows)[0] : null;
  }

  list({
    type = null,
    accountId = null,
    categoryId = null,
    sourceId = null,
    tagId = null,
    search = null,
    sortBy = 'date_desc',
    fromTs = null,
    toTs = null,
    includeReversed = false,
    limit = 200,
    offset = 0,
  } = {}) {
    const clauses = [];
    const params = [];

    if (!includeReversed) {
      clauses.push('t.is_reversed = 0');
    }

    if (type) {
      clauses.push('t.type = ?');
      params.push(type);
    }
    if (accountId) {
      clauses.push('(t.account_id = ? OR t.to_account_id = ?)');
      params.push(accountId, accountId);
    }
    if (categoryId) {
      clauses.push('t.category_id = ?');
      params.push(categoryId);
    }
    if (sourceId) {
      clauses.push('t.source_id = ?');
      params.push(sourceId);
    }
    if (tagId) {
      clauses.push('EXISTS (SELECT 1 FROM transaction_tags tt WHERE tt.transaction_id = t.id AND tt.tag_id = ?)');
      params.push(tagId);
    }
    if (search && search.trim()) {
      const q = `%${search.trim().toLowerCase()}%`;
      clauses.push(
        `(LOWER(COALESCE(t.note, '')) LIKE ? OR LOWER(COALESCE(c.name, '')) LIKE ? OR LOWER(COALESCE(s.name, '')) LIKE ? OR CAST(t.amount_paise AS TEXT) LIKE ?)`
      );
      params.push(q, q, q, q);
    }
    if (fromTs !== null) {
      clauses.push('t.occurred_at >= ?');
      params.push(fromTs);
    }
    if (toTs !== null) {
      clauses.push('t.occurred_at <= ?');
      params.push(toTs);
    }

    const orderMap = {
      date_desc: 'COALESCE(t.occurred_at, 0) DESC, t.created_at DESC',
      date_asc: 'COALESCE(t.occurred_at, 0) ASC, t.created_at ASC',
      amount_desc: 't.amount_paise DESC, t.created_at DESC',
      amount_asc: 't.amount_paise ASC, t.created_at ASC',
    };
    const orderBy = orderMap[sortBy] || orderMap.date_desc;

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit, offset);

    const rows = this.db.query(
      `SELECT t.* FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN sources s ON s.id = t.source_id
       ${where}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
      params
    );
    return this._attachTags(rows);
  }

  async create({
    type,
    amountPaise,
    accountId,
    toAccountId = null,
    categoryId = null,
    sourceId = null,
    note = null,
    occurredAt = Date.now(),
    tagIds = [],
    v1LegacyId = null,
  }) {
    const id = crypto.randomUUID();
    const now = Date.now();
    const uniqueTags = [...new Set(tagIds)];

    await this.db.mutate((db) => {
      db.run(
        `INSERT INTO transactions
         (id, type, amount_paise, account_id, to_account_id, category_id, source_id, note, occurred_at, v1_legacy_id, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          id,
          type,
          amountPaise,
          accountId,
          type === 'transfer' ? toAccountId : null,
          type === 'transfer' ? null : categoryId,
          sourceId,
          note ? note.trim() : null,
          occurredAt,
          v1LegacyId,
          now,
          now,
        ]
      );

      for (const tagId of uniqueTags) {
        db.run('INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)', [id, tagId]);
      }
    });

    return this.getById(id);
  }

  async update(id, {
    expectedVersion,
    type,
    amountPaise,
    accountId,
    toAccountId,
    categoryId,
    sourceId,
    storageLocationId,
    denominationJson,
    note,
    occurredAt,
    tagIds,
  }) {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new Error('expectedVersion is required for transaction updates');
    }

    await this.db.mutate((db) => {
      const existing = this.getById(id);
      if (!existing) throw new Error('Transaction not found');
      if (existing.is_reversed) {
        throw new ConcurrencyConflictError('Cannot modify a reversed transaction');
      }
      if (existing.version !== expectedVersion) {
        throw new ConcurrencyConflictError(
          `Concurrency conflict: expected version ${expectedVersion}, but found ${existing.version}`
        );
      }

      const nextType = type !== undefined ? type : existing.type;
      const nextAmount = amountPaise !== undefined ? amountPaise : existing.amount_paise;
      const nextAccount = accountId !== undefined ? accountId : existing.account_id;
      const nextToAccount =
        nextType === 'transfer'
          ? (toAccountId !== undefined ? toAccountId : existing.to_account_id)
          : null;
      const nextCategory =
        nextType === 'transfer'
          ? null
          : (categoryId !== undefined ? categoryId : existing.category_id);
      const nextSource = sourceId !== undefined ? sourceId : existing.source_id;
      const nextStorageLoc = storageLocationId !== undefined ? storageLocationId : existing.storage_location_id;
      const nextDenomJson = denominationJson !== undefined ? denominationJson : existing.denomination_json;
      const nextNote = note !== undefined ? (note ? note.trim() : null) : existing.note;
      const nextOccurred = occurredAt !== undefined ? occurredAt : existing.occurred_at;
      const now = Date.now();

      db.run(
        `UPDATE transactions
         SET type = ?, amount_paise = ?, account_id = ?, to_account_id = ?,
             category_id = ?, source_id = ?, storage_location_id = ?, denomination_json = ?,
             note = ?, occurred_at = ?, updated_at = ?, version = version + 1
         WHERE id = ? AND version = ? AND is_reversed = 0`,
        [
          nextType,
          nextAmount,
          nextAccount,
          nextToAccount,
          nextCategory,
          nextSource,
          nextStorageLoc,
          nextDenomJson,
          nextNote,
          nextOccurred,
          now,
          id,
          expectedVersion,
        ]
      );

      if (db.getRowsModified() !== 1) {
        throw new ConcurrencyConflictError('Transaction update failed due to concurrent modification');
      }

      if (tagIds !== undefined) {
        db.run('DELETE FROM transaction_tags WHERE transaction_id = ?', [id]);
        for (const tagId of [...new Set(tagIds)]) {
          db.run('INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)', [id, tagId]);
        }
      }
    });

    return this.getById(id);
  }

  async reverseById(id, reason = null, expectedVersion) {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new Error('expectedVersion is required for transaction reversals');
    }

    const now = Date.now();
    const cleanReason = reason ? String(reason).trim() : null;

    await this.db.mutate((db) => {
      const existing = this.getById(id);
      if (!existing) throw new Error('Transaction not found');
      if (existing.is_reversed) {
        throw new ConcurrencyConflictError('Transaction is already reversed');
      }
      if (existing.version !== expectedVersion) {
        throw new ConcurrencyConflictError(
          `Concurrency conflict: expected version ${expectedVersion}, but found ${existing.version}`
        );
      }

      db.run(
        `UPDATE transactions
         SET is_reversed = 1, reversed_at = ?, reversal_reason = ?, updated_at = ?, version = version + 1
         WHERE id = ? AND version = ? AND is_reversed = 0`,
        [now, cleanReason, now, id, expectedVersion]
      );

      if (db.getRowsModified() !== 1) {
        throw new ConcurrencyConflictError('Transaction reversal failed due to concurrent modification');
      }
    });
    return this.getById(id);
  }
}

module.exports = { TransactionsRepository, ConcurrencyConflictError };
