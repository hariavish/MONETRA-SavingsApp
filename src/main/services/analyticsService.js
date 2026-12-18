'use strict';

class AnalyticsService {
  constructor(dbManager, balanceService, goalAllocationService, budgetService) {
    this.db = dbManager;
    this.balanceService = balanceService;
    this.goalAllocationService = goalAllocationService;
    this.budgetService = budgetService;
  }

  getOverview({ fromTs = null, toTs = null, accountId = null, monthKey = null } = {}) {
    const clauses = ['t.is_reversed = 0'];
    const params = [];

    if (accountId) {
      clauses.push('(t.account_id = ? OR t.to_account_id = ?)');
      params.push(accountId, accountId);
    }
    if (fromTs !== null) {
      clauses.push('t.occurred_at >= ?');
      params.push(fromTs);
    }
    if (toTs !== null) {
      clauses.push('t.occurred_at <= ?');
      params.push(toTs);
    }

    const where = `WHERE ${clauses.join(' AND ')}`;

    // 1. Income vs Expense (transfers excluded)
    const ieRow = this.db.query(
      `SELECT
         COALESCE(SUM(CASE WHEN t.type = 'income'  THEN t.amount_paise ELSE 0 END), 0) AS income_paise,
         COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_paise ELSE 0 END), 0) AS expense_paise
       FROM transactions t ${where}`,
      params
    )[0] || { income_paise: 0, expense_paise: 0 };

    // 2. Monthly Cashflow (dated transactions only — never fabricate dates for undated)
    const datedClauses = [...clauses, 't.occurred_at IS NOT NULL', "t.type IN ('income', 'expense')"];
    const datedWhere = `WHERE ${datedClauses.join(' AND ')}`;
    const datedRows = this.db.query(
      `SELECT t.type, t.amount_paise, t.occurred_at
       FROM transactions t ${datedWhere}
       ORDER BY t.occurred_at ASC`,
      params
    );

    const byMonth = new Map();
    for (const r of datedRows) {
      const d = new Date(r.occurred_at);
      const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!byMonth.has(mk)) byMonth.set(mk, { month_key: mk, income_paise: 0, expense_paise: 0 });
      const bucket = byMonth.get(mk);
      if (r.type === 'income') bucket.income_paise += r.amount_paise;
      else bucket.expense_paise += r.amount_paise;
    }

    const monthlyCashflow = [...byMonth.values()]
      .sort((a, b) => a.month_key.localeCompare(b.month_key))
      .map((m) => ({ ...m, net_paise: m.income_paise - m.expense_paise }));

    // 3. Expense Category Breakdown
    const expCatRows = this.db.query(
      `SELECT t.category_id, COALESCE(c.name, 'Uncategorized') AS name, SUM(t.amount_paise) AS total_paise
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       ${where} AND t.type = 'expense'
       GROUP BY t.category_id, c.name
       ORDER BY total_paise DESC`,
      params
    );

    // 4. Income Source Breakdown
    const incSrcRows = this.db.query(
      `SELECT t.source_id, COALESCE(s.name, 'Unspecified') AS name, SUM(t.amount_paise) AS total_paise
       FROM transactions t
       LEFT JOIN sources s ON s.id = t.source_id
       ${where} AND t.type = 'income'
       GROUP BY t.source_id, s.name
       ORDER BY total_paise DESC`,
      params
    );

    // 5. Net-worth / Total-balance trend (opening balances + cumulative dated net cashflow)
    const accounts = this.balanceService.getAccountBalances({ includeArchived: true });
    const relevantAccounts = accountId ? accounts.filter((a) => a.id === accountId) : accounts;
    const openingTotal = relevantAccounts.reduce((sum, a) => sum + a.opening_balance_paise, 0);

    let running = openingTotal;
    const netWorthTrend = monthlyCashflow.map((m) => {
      running += m.net_paise;
      return { month_key: m.month_key, balance_paise: running };
    });

    const undatedRow = this.db.query(
      `SELECT
         COUNT(*) AS undated_count,
         COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_paise WHEN t.type = 'expense' THEN -t.amount_paise ELSE 0 END), 0) AS undated_net_paise
       FROM transactions t
       WHERE t.is_reversed = 0 AND t.occurred_at IS NULL` + (accountId ? ' AND (t.account_id = ? OR t.to_account_id = ?)' : ''),
      accountId ? [accountId, accountId] : []
    )[0] || { undated_count: 0, undated_net_paise: 0 };

    // 6. Savings Progress
    const savingsProgress = this.goalAllocationService
      .listGoalsWithProgress({ includeArchived: false })
      .map((g) => ({ name: g.name, allocated_paise: g.allocated_paise, target_paise: g.target_paise }));

    // 7. Budget Utilization
    const now = new Date();
    const effectiveMonth = monthKey || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const budgetUtilization = this.budgetService
      .listBudgetsWithSpending(effectiveMonth, { includeArchived: false })
      .map((b) => ({
        category_name: b.category_name,
        spent_paise: b.spent_paise,
        limit_paise: b.limit_paise,
      }));

    // 8. Account Distribution
    const accountDistribution = relevantAccounts
      .filter((a) => a.balance_paise > 0 || !a.is_archived)
      .map((a) => ({ name: a.name, balance_paise: a.balance_paise, is_archived: Boolean(a.is_archived) }));

    return {
      incomeVsExpense: ieRow,
      monthlyCashflow,
      expenseByCategory: expCatRows,
      incomeBySource: incSrcRows,
      netWorthTrend,
      savingsProgress,
      budgetUtilization,
      accountDistribution,
      undatedCount: undatedRow.undated_count,
      undatedNetPaise: undatedRow.undated_net_paise,
      effectiveMonth,
    };
  }
}

module.exports = { AnalyticsService };
