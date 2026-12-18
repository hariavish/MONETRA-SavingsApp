'use strict';

function getMonthBounds(monthKey) {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) throw new Error('Invalid monthKey format (expected YYYY-MM)');
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) throw new Error('Month must be between 01 and 12');

  const startMs = new Date(year, month - 1, 1, 0, 0, 0, 0).getTime();
  const endMs = new Date(year, month, 1, 0, 0, 0, 0).getTime();
  return { startMs, endMs };
}

class BudgetService {
  constructor(dbManager, budgetsRepo, categoriesRepo) {
    this.db = dbManager;
    this.budgetsRepo = budgetsRepo;
    this.categoriesRepo = categoriesRepo;
  }

  /**
   * Computes monthly overall and category budgets with actual expense spending.
   * Strictly excludes income and transfers.
   */
  listBudgetsWithSpending(monthKey, { includeArchived = false } = {}) {
    const { startMs, endMs } = getMonthBounds(monthKey);
    const budgets = this.budgetsRepo.list({ monthKey, includeArchived });

    const overallSpentRow = this.db.query(
      `SELECT COALESCE(SUM(amount_paise), 0) AS spent_paise
       FROM transactions
       WHERE is_reversed = 0 AND type = 'expense' AND occurred_at >= ? AND occurred_at < ?`,
      [startMs, endMs]
    )[0];
    const overallSpent = overallSpentRow ? overallSpentRow.spent_paise : 0;

    const categoryRows = this.db.query(
      `SELECT category_id, COALESCE(SUM(amount_paise), 0) AS spent_paise
       FROM transactions
       WHERE is_reversed = 0 AND type = 'expense' AND category_id IS NOT NULL AND occurred_at >= ? AND occurred_at < ?
       GROUP BY category_id`,
      [startMs, endMs]
    );
    const spentByCategory = new Map();
    for (const r of categoryRows) spentByCategory.set(r.category_id, r.spent_paise);

    const catMap = new Map(
      this.categoriesRepo.list({ includeArchived: true }).map((c) => [c.id, c])
    );

    return budgets.map((b) => {
      const spentPaise = b.category_id === null
        ? overallSpent
        : (spentByCategory.get(b.category_id) || 0);
      const remainingPaise = b.limit_paise - spentPaise;
      const utilizationPct = Number(((spentPaise / b.limit_paise) * 100).toFixed(2));
      const cat = b.category_id ? catMap.get(b.category_id) : null;

      return {
        ...b,
        category_name: cat ? cat.name : 'Overall Monthly Budget',
        category_is_archived: cat ? Boolean(cat.is_archived) : false,
        spent_paise: spentPaise,
        remaining_paise: remainingPaise,
        utilization_pct: utilizationPct,
        is_over_budget: spentPaise > b.limit_paise,
      };
    });
  }
}

module.exports = { BudgetService, getMonthBounds };
