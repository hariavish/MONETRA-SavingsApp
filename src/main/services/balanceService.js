'use strict';

function assertSafePaise(value, label) {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Balance overflow: ${label} exceeds safe integer range`);
  }
  return value;
}

class BalanceService {
  constructor(dbManager, accountsRepo, goalAllocationsRepo) {
    this.db = dbManager;
    this.accountsRepo = accountsRepo;
    this.goalAllocationsRepo = goalAllocationsRepo;
  }

  _computeLedgerDeltas() {
    const rows = this.db.query(`
      SELECT
        a.id AS account_id,
        COALESCE((SELECT SUM(t.amount_paise) FROM transactions t WHERE t.is_reversed = 0 AND t.type = 'income'   AND t.account_id = a.id), 0) AS income_paise,
        COALESCE((SELECT SUM(t.amount_paise) FROM transactions t WHERE t.is_reversed = 0 AND t.type = 'expense'  AND t.account_id = a.id), 0) AS expense_paise,
        COALESCE((SELECT SUM(t.amount_paise) FROM transactions t WHERE t.is_reversed = 0 AND t.type = 'transfer' AND t.to_account_id = a.id), 0) AS transfers_in_paise,
        COALESCE((SELECT SUM(t.amount_paise) FROM transactions t WHERE t.is_reversed = 0 AND t.type = 'transfer' AND t.account_id = a.id), 0) AS transfers_out_paise
      FROM accounts a
    `);
    const map = new Map();
    for (const r of rows) map.set(r.account_id, r);
    return map;
  }

  getAccountBalances({ includeArchived = true } = {}) {
    const accounts = this.accountsRepo.list({ includeArchived });
    const deltas = this._computeLedgerDeltas();
    const allocs = this.goalAllocationsRepo.sumByAccount();

    return accounts.map((acc) => {
      const d = deltas.get(acc.id) || {
        income_paise: 0,
        expense_paise: 0,
        transfers_in_paise: 0,
        transfers_out_paise: 0,
      };
      const balancePaise = assertSafePaise(
        acc.opening_balance_paise +
          d.income_paise -
          d.expense_paise +
          d.transfers_in_paise -
          d.transfers_out_paise,
        `account ${acc.name} balance`
      );

      const allocatedPaise = assertSafePaise(allocs.get(acc.id) || 0, `account ${acc.name} allocated`);
      const unallocatedPaise = assertSafePaise(balancePaise - allocatedPaise, `account ${acc.name} unallocated`);
      const deficitPaise = Math.max(0, allocatedPaise - balancePaise);

      return {
        ...acc,
        income_paise: d.income_paise,
        expense_paise: d.expense_paise,
        transfers_in_paise: d.transfers_in_paise,
        transfers_out_paise: d.transfers_out_paise,
        balance_paise: balancePaise,
        allocated_paise: allocatedPaise,
        unallocated_paise: unallocatedPaise,
        deficit_paise: deficitPaise,
      };
    });
  }

  getAccountBalanceById(accountId) {
    return this.getAccountBalances({ includeArchived: true }).find((a) => a.id === accountId) || null;
  }

  /**
   * Overall financial summary across ALL accounts (including archived accounts
   * so historical balances are preserved unless reconciled to zero).
   * Transfers are strictly excluded from income and expense totals.
   */
  getTotalSummary() {
    const allAccounts = this.getAccountBalances({ includeArchived: true });
    let totalBalancePaise = 0;
    let totalAllocatedPaise = 0;
    let totalDeficitPaise = 0;

    for (const acc of allAccounts) {
      totalBalancePaise = assertSafePaise(totalBalancePaise + acc.balance_paise, 'total balance');
      totalAllocatedPaise = assertSafePaise(totalAllocatedPaise + acc.allocated_paise, 'total allocated');
      totalDeficitPaise = assertSafePaise(totalDeficitPaise + acc.deficit_paise, 'total deficit');
    }

    const totalsRow = this.db.query(`
      SELECT
        COALESCE(SUM(CASE WHEN type = 'income'  THEN amount_paise ELSE 0 END), 0) AS total_income_paise,
        COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_paise ELSE 0 END), 0) AS total_expense_paise
      FROM transactions
      WHERE is_reversed = 0
    `)[0] || { total_income_paise: 0, total_expense_paise: 0 };

    return {
      total_balance_paise: totalBalancePaise,
      total_allocated_paise: totalAllocatedPaise,
      total_unallocated_paise: totalBalancePaise - totalAllocatedPaise,
      total_deficit_paise: totalDeficitPaise,
      total_income_paise: totalsRow.total_income_paise,
      total_expense_paise: totalsRow.total_expense_paise,
      account_count: allAccounts.length,
    };
  }
}

module.exports = { BalanceService };
