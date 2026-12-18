'use strict';

const crypto = require('crypto');
const { parseTransactionAmount } = require('./money');

const DENOMINATIONS = Object.freeze([500, 200, 100, 50, 20, 10, 5, 2, 1]);

/**
 * Greedy denomination breakdown from a positive rupee amount (string or number).
 * Uses exact integer paise; any fractional rupee remainder (1..99 paise) is
 * returned separately as `unclassifiedPaise`.
 */
function calculateGreedyDenominations(amountInput) {
  const totalPaise = parseTransactionAmount(amountInput);
  let remainingRupees = Math.floor(totalPaise / 100);
  const unclassifiedPaise = totalPaise % 100;

  const denominations = {};
  for (const denom of DENOMINATIONS) {
    const qty = Math.floor(remainingRupees / denom);
    remainingRupees %= denom;
    denominations[String(denom)] = qty;
  }

  return {
    totalPaise,
    wholeRupees: Math.floor(totalPaise / 100),
    unclassifiedPaise,
    denominations,
  };
}

/**
 * Validates denomination quantities and computes exact total in integer paise.
 * Allows zero quantities, rejects negative/fractional/non-finite values, and guards safe integer overflow.
 */
function calculateDenominationsPaise(rawMap, unclassifiedPaise = 0) {
  if (!rawMap || typeof rawMap !== 'object') {
    throw new Error('Denominations must be an object');
  }
  if (!Number.isInteger(unclassifiedPaise) || unclassifiedPaise < 0 || unclassifiedPaise > 99) {
    throw new Error('Unclassified change must be between 0 and 99 paise');
  }

  const normalized = {};
  let totalPaise = unclassifiedPaise;

  for (const denom of DENOMINATIONS) {
    const rawVal = rawMap[String(denom)] ?? rawMap[denom] ?? 0;
    const qty = typeof rawVal === 'string' && rawVal.trim() === '' ? 0 : Number(rawVal);

    if (!Number.isInteger(qty) || qty < 0) {
      throw new Error(`Invalid quantity for ₹${denom}: must be a non-negative whole number`);
    }

    const linePaise = denom * 100 * qty;
    if (!Number.isSafeInteger(linePaise) || !Number.isSafeInteger(totalPaise + linePaise)) {
      throw new Error('Total cash savings exceeds safe integer range');
    }

    normalized[String(denom)] = qty;
    totalPaise += linePaise;
  }

  return { normalized, unclassifiedPaise, totalPaise };
}

class CashSavingsService {
  constructor(dbManager, storageLocationsRepo, balanceService) {
    this.db = dbManager;
    this.storageLocationsRepo = storageLocationsRepo;
    this.balanceService = balanceService;
  }

  async saveCashEntry({
    denominations,
    unclassifiedPaise = 0,
    storageLocationId,
    accountId = null,
    note = null,
    occurredAt = Date.now(),
  }) {
    this.storageLocationsRepo.ensureDefaults();

    const { normalized, totalPaise } = calculateDenominationsPaise(denominations, unclassifiedPaise);
    if (totalPaise <= 0) {
      throw new Error('Enter a valid amount or at least one coin/note quantity to save');
    }

    const location = this.storageLocationsRepo.getById(storageLocationId);
    if (!location) throw new Error('Selected storage location not found');
    if (location.is_archived) throw new Error('Cannot save to an archived storage location');

    const now = Date.now();
    const txId = crypto.randomUUID();
    const denomJson = JSON.stringify({ ...normalized, unclassifiedPaise });
    let resolvedAccountId = accountId || location.account_id || null;

    await this.db.mutate((db) => {
      if (!resolvedAccountId) {
        const existingCash = this.db.query(
          "SELECT id FROM accounts WHERE type = 'cash' AND is_archived = 0 ORDER BY created_at ASC LIMIT 1"
        )[0];
        if (existingCash) {
          resolvedAccountId = existingCash.id;
        } else {
          resolvedAccountId = crypto.randomUUID();
          db.run(
            `INSERT INTO accounts (id, name, type, opening_balance_paise, is_archived, created_at)
             VALUES (?, 'Cash Savings', 'cash', 0, 0, ?)`,
            [resolvedAccountId, now]
          );
        }
      } else {
        const acc = this.db.query('SELECT id, is_archived FROM accounts WHERE id = ?', [resolvedAccountId])[0];
        if (!acc) throw new Error('Selected account not found');
        if (acc.is_archived) throw new Error('Cannot save to an archived account');
      }

      let catRow = this.db.query(
        "SELECT id FROM categories WHERE name = 'Cash Savings' AND type = 'income'"
      )[0];
      let categoryId;
      if (catRow) {
        categoryId = catRow.id;
      } else {
        categoryId = crypto.randomUUID();
        db.run(
          `INSERT INTO categories (id, name, type, is_default, is_archived, created_at)
           VALUES (?, 'Cash Savings', 'income', 1, 0, ?)`,
          [categoryId, now]
        );
      }

      db.run(
        `INSERT INTO transactions
         (id, type, amount_paise, account_id, to_account_id, category_id, source_id, note, occurred_at, storage_location_id, denomination_json, version, created_at, updated_at)
         VALUES (?, 'income', ?, ?, NULL, ?, NULL, ?, ?, ?, ?, 1, ?, ?)`,
        [
          txId,
          totalPaise,
          resolvedAccountId,
          categoryId,
          note ? note.trim() : `Cash saved in ${location.name}`,
          occurredAt,
          location.id,
          denomJson,
          now,
          now,
        ]
      );
    });

    const created = this.db.query('SELECT * FROM transactions WHERE id = ?', [txId])[0];
    return {
      ...created,
      denominations: normalized,
      unclassifiedPaise,
      storage_location_name: location.name,
    };
  }

  getMySavingsOverview({ includeReversed = false } = {}) {
    this.storageLocationsRepo.ensureDefaults();

    const accounts = this.balanceService.getAccountBalances({ includeArchived: true });
    const summary = this.balanceService.getTotalSummary();

    let totalCashAccountsPaise = 0;
    let totalBankAccountsPaise = 0;
    for (const a of accounts) {
      if (a.type === 'cash' || a.type === 'wallet') totalCashAccountsPaise += a.balance_paise;
      else if (a.type === 'bank' || a.type === 'savings') totalBankAccountsPaise += a.balance_paise;
    }

    const byLocation = this.db.query(`
      SELECT
        sl.id,
        sl.name,
        sl.is_archived,
        COALESCE(SUM(CASE WHEN t.is_reversed = 0 AND t.type = 'income' THEN t.amount_paise ELSE 0 END), 0) AS total_paise,
        COUNT(CASE WHEN t.is_reversed = 0 AND t.type = 'income' THEN 1 END) AS entry_count
      FROM storage_locations sl
      LEFT JOIN transactions t ON t.storage_location_id = sl.id
      GROUP BY sl.id, sl.name, sl.is_archived
      ORDER BY total_paise DESC, sl.name ASC
    `);

    const revFilter = includeReversed ? '' : 'AND t.is_reversed = 0';
    const entries = this.db.query(`
      SELECT
        t.*,
        sl.name AS storage_location_name,
        a.name AS account_name
      FROM transactions t
      LEFT JOIN storage_locations sl ON sl.id = t.storage_location_id
      LEFT JOIN accounts a ON a.id = t.account_id
      WHERE (t.storage_location_id IS NOT NULL OR t.denomination_json IS NOT NULL)
        ${revFilter}
      ORDER BY COALESCE(t.occurred_at, 0) DESC, t.created_at DESC
      LIMIT 250
    `).map((r) => {
      let denominations = null;
      if (r.denomination_json) {
        try { denominations = JSON.parse(r.denomination_json); } catch {}
      }
      return { ...r, denominations };
    });

    return {
      totalSavingsPaise: summary.total_balance_paise,
      totalCashAccountsPaise,
      totalBankAccountsPaise,
      totalExpensesPaise: summary.total_expense_paise,
      accounts,
      byLocation,
      entries,
    };
  }
}

module.exports = {
  CashSavingsService,
  DENOMINATIONS,
  calculateGreedyDenominations,
  calculateDenominationsPaise,
};
