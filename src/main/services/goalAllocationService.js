'use strict';

const crypto = require('crypto');
const { parseGoalAllocation, parseGoalRelease } = require('./money');

class GoalAllocationService {
  constructor(goalsRepo, goalAllocationsRepo, balanceService) {
    this.goalsRepo = goalsRepo;
    this.goalAllocationsRepo = goalAllocationsRepo;
    this.balanceService = balanceService;
    this.db = goalAllocationsRepo.db;
  }

  listGoalsWithProgress({ includeArchived = true } = {}) {
    const goals = this.goalsRepo.list({ includeArchived });
    const sums = this.goalAllocationsRepo.sumByGoal();

    const accountMap = new Map(
      this.balanceService.getAccountBalances({ includeArchived: true }).map((a) => [a.id, a])
    );
    const goalAccountRows = this.db.query(
      `SELECT goal_id, account_id, COALESCE(SUM(amount_paise), 0) AS allocated_paise
       FROM goal_allocations
       GROUP BY goal_id, account_id
       HAVING allocated_paise > 0`
    );
    const deficitsByGoal = new Map();
    for (const row of goalAccountRows) {
      const acc = accountMap.get(row.account_id);
      if (acc && acc.deficit_paise > 0) {
        if (!deficitsByGoal.has(row.goal_id)) deficitsByGoal.set(row.goal_id, []);
        deficitsByGoal.get(row.goal_id).push({
          account_id: acc.id,
          account_name: acc.name,
          account_is_archived: Boolean(acc.is_archived),
          goal_allocated_in_account_paise: row.allocated_paise,
          account_deficit_paise: acc.deficit_paise,
        });
      }
    }

    return goals.map((g) => {
      const allocatedPaise = sums.get(g.id) || 0;
      const remainingPaise = Math.max(0, g.target_paise - allocatedPaise);
      const progressPct = Math.min(100, Number(((allocatedPaise / g.target_paise) * 100).toFixed(2)));
      const backingDeficits = deficitsByGoal.get(g.id) || [];
      const backingDeficitPaise = backingDeficits.reduce(
        (sum, d) => sum + Math.min(d.goal_allocated_in_account_paise, d.account_deficit_paise),
        0
      );

      return {
        ...g,
        allocated_paise: allocatedPaise,
        remaining_paise: remainingPaise,
        progress_pct: progressPct,
        is_completed: allocatedPaise >= g.target_paise,
        has_allocation_deficit: backingDeficits.length > 0,
        backing_deficit_paise: backingDeficitPaise,
        backing_deficits: backingDeficits,
      };
    });
  }

  async allocate({ goalId, accountId, amount, note = null, occurredAt = Date.now() }) {
    const amountPaise = parseGoalAllocation(amount);
    const id = crypto.randomUUID();
    const now = Date.now();

    // Perform check + insert atomically inside the serialized db.mutate queue
    // so concurrent allocations against the same account cannot over-allocate.
    await this.db.mutate((db) => {
      const goal = this.goalsRepo.getById(goalId);
      if (!goal) throw new Error('Savings goal not found');
      if (goal.is_archived) throw new Error('Cannot allocate to an archived savings goal');

      const account = this.balanceService.getAccountBalanceById(accountId);
      if (!account) throw new Error('Account not found');
      if (account.is_archived) throw new Error('Cannot allocate from an archived account');

      if (amountPaise > account.unallocated_paise) {
        throw new Error('Insufficient unallocated funds in the selected account');
      }

      db.run(
        `INSERT INTO goal_allocations (id, goal_id, account_id, amount_paise, note, occurred_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, goalId, accountId, amountPaise, note ? note.trim() : null, occurredAt, now]
      );
    });

    return this.goalAllocationsRepo.getById(id);
  }

  async release({ goalId, accountId, amount, note = null, occurredAt = Date.now() }) {
    const amountPaise = parseGoalRelease(amount);
    const id = crypto.randomUUID();
    const now = Date.now();

    await this.db.mutate((db) => {
      const goal = this.goalsRepo.getById(goalId);
      if (!goal) throw new Error('Savings goal not found');

      const account = this.balanceService.getAccountBalanceById(accountId);
      if (!account) throw new Error('Account not found');

      const prevAllocated = this.goalAllocationsRepo.sumForGoalAndAccount(goalId, accountId);
      if (Math.abs(amountPaise) > prevAllocated) {
        throw new Error('Cannot release more than previously allocated from this account');
      }

      db.run(
        `INSERT INTO goal_allocations (id, goal_id, account_id, amount_paise, note, occurred_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, goalId, accountId, amountPaise, note ? note.trim() : null, occurredAt, now]
      );
    });

    return this.goalAllocationsRepo.getById(id);
  }
}

module.exports = { GoalAllocationService };
