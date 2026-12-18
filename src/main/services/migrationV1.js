'use strict';

const fs = require('fs');
const crypto = require('crypto');
const { parseTransactionAmount } = require('./money');

class MigrationV1Service {
  constructor(dbManager, backupService, balanceService) {
    this.dbManager = dbManager;
    this.backupService = backupService;
    this.balanceService = balanceService;
  }

  _loadExistingSignatures() {
    const legacyIds = new Set(
      this.dbManager
        .query('SELECT v1_legacy_id FROM transactions WHERE v1_legacy_id IS NOT NULL')
        .map((r) => r.v1_legacy_id)
    );

    const txRows = this.dbManager.query(`
      SELECT t.amount_paise, t.occurred_at, LOWER(COALESCE(s.name, '')) AS source_lower
      FROM transactions t
      LEFT JOIN sources s ON s.id = t.source_id
      WHERE t.is_reversed = 0
    `);
    const signatures = new Set(
      txRows.map((r) => `${r.amount_paise}|${r.source_lower}|${r.occurred_at ?? 'null'}`)
    );

    return { legacyIds, signatures };
  }

  previewV1Backup(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error('Selected Version 1 JSON file does not exist');
    }

    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      throw new Error(`Could not read JSON file: ${err.message}`);
    }

    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error('Selected file is not valid JSON');
    }

    if (!data || typeof data !== 'object' || !Array.isArray(data.entries)) {
      throw new Error('Invalid Version 1 backup format: missing entries array');
    }

    const { legacyIds, signatures } = this._loadExistingSignatures();
    const seenInFileIds = new Set();
    const seenInFileSigs = new Set();

    const validEntries = [];
    const invalidEntries = [];
    const sourceSet = new Set();
    let totalValidPaise = 0;
    let duplicateCount = 0;

    data.entries.forEach((entry, index) => {
      try {
        if (!entry || typeof entry !== 'object') {
          throw new Error('Entry must be an object');
        }
        if (typeof entry.id !== 'string' || !entry.id.trim()) {
          throw new Error('Missing or invalid entry id');
        }
        const v1Id = entry.id.trim();
        if (v1Id.length > 100) {
          throw new Error('Entry id exceeds 100 characters');
        }

        if (typeof entry.source !== 'string' || !entry.source.trim()) {
          throw new Error('Missing or invalid entry source');
        }
        const source = entry.source.trim();
        if (source.length > 40) {
          throw new Error('Source exceeds 40 characters');
        }

        const amountPaise = parseTransactionAmount(entry.amount);

        let ts = null;
        if (entry.ts !== null && entry.ts !== undefined) {
          if (typeof entry.ts !== 'number' || !Number.isSafeInteger(entry.ts) || entry.ts <= 0) {
            throw new Error('Invalid timestamp (must be null or positive integer)');
          }
          ts = entry.ts;
        }

        const sig = `${amountPaise}|${source.toLowerCase()}|${ts ?? 'null'}`;
        let isDuplicate = false;
        let duplicateReason = null;

        if (legacyIds.has(v1Id) || seenInFileIds.has(v1Id)) {
          isDuplicate = true;
          duplicateReason = 'Already imported or duplicate V1 ID';
        } else if (signatures.has(sig) || seenInFileSigs.has(sig)) {
          isDuplicate = true;
          duplicateReason = 'Potential duplicate (matching amount, source & date)';
        }

        seenInFileIds.add(v1Id);
        seenInFileSigs.add(sig);

        if (isDuplicate) duplicateCount++;
        totalValidPaise += amountPaise;
        if (!Number.isSafeInteger(totalValidPaise)) {
          throw new Error('Total imported amount exceeds safe integer range');
        }

        sourceSet.add(source);
        validEntries.push({
          index,
          v1Id,
          amountPaise,
          source,
          ts,
          isDuplicate,
          duplicateReason,
        });
      } catch (err) {
        invalidEntries.push({
          index,
          raw: entry,
          reason: err.message,
        });
      }
    });

    let goalPaise = 0;
    let goalWarning = null;
    if (data.goal !== undefined && data.goal !== null && data.goal !== 0) {
      try {
        goalPaise = parseTransactionAmount(data.goal);
      } catch (err) {
        goalWarning = `Legacy goal ignored: ${err.message}`;
      }
    }

    return {
      filePath,
      totalCount: data.entries.length,
      validCount: validEntries.length,
      invalidCount: invalidEntries.length,
      duplicateCount,
      totalValidPaise,
      uniqueSources: [...sourceSet].sort(),
      goalPaise,
      goalWarning,
      entries: validEntries,
      invalidEntries,
    };
  }

  async executeV1Migration({
    filePath,
    selectedIndices = null,
    includeDuplicates = false,
    targetAccountName = 'V1 Imported Savings',
    importGoal = true,
  }) {
    const preview = this.previewV1Backup(filePath);
    if (preview.validCount === 0) {
      throw new Error('No valid transactions found to import');
    }

    let toImport;
    if (Array.isArray(selectedIndices)) {
      const wanted = new Set(selectedIndices);
      toImport = preview.entries.filter((e) => wanted.has(e.index));
    } else if (includeDuplicates) {
      toImport = preview.entries;
    } else {
      toImport = preview.entries.filter((e) => !e.isDuplicate);
    }

    if (toImport.length === 0) {
      throw new Error('No transactions selected for import');
    }

    // 1. Create pre-migration backup of the current DB before any mutation
    const backupRes = await this.backupService.createBackup();
    const now = Date.now();
    const skippedCount = preview.totalCount - toImport.length;

    let accountId;
    let importedTotalPaise = 0;
    let migratedGoalId = null;
    let goalAllocatedPaise = 0;

    // 2. Perform transactional import
    await this.dbManager.mutate((db) => {
      // Resolve or create target account
      const accRow = this.dbManager.query(
        'SELECT id FROM accounts WHERE name = ?',
        [targetAccountName]
      )[0];
      if (accRow) {
        accountId = accRow.id;
      } else {
        accountId = crypto.randomUUID();
        db.run(
          `INSERT INTO accounts (id, name, type, opening_balance_paise, is_archived, created_at)
           VALUES (?, ?, 'savings', 0, 0, ?)`,
          [accountId, targetAccountName, now]
        );
      }

      // Resolve or create income category
      const catRow = this.dbManager.query(
        "SELECT id FROM categories WHERE name = 'Imported Savings' AND type = 'income'",
        []
      )[0];
      let categoryId;
      if (catRow) {
        categoryId = catRow.id;
      } else {
        categoryId = crypto.randomUUID();
        db.run(
          `INSERT INTO categories (id, name, type, is_default, is_archived, created_at)
           VALUES (?, 'Imported Savings', 'income', 0, 0, ?)`,
          [categoryId, now]
        );
      }

      // Cache existing sources by lower-case name
      const sourceMap = new Map(
        this.dbManager
          .query('SELECT id, name FROM sources')
          .map((s) => [s.name.toLowerCase(), s.id])
      );

      // Existing v1_legacy_ids in DB
      const existingLegacyIds = new Set(
        this.dbManager
          .query('SELECT v1_legacy_id FROM transactions WHERE v1_legacy_id IS NOT NULL')
          .map((r) => r.v1_legacy_id)
      );

      for (const entry of toImport) {
        const srcKey = entry.source.toLowerCase();
        let sourceId = sourceMap.get(srcKey);
        if (!sourceId) {
          sourceId = crypto.randomUUID();
          db.run(
            `INSERT INTO sources (id, name, default_category_id, is_archived, created_at)
             VALUES (?, ?, ?, 0, ?)`,
            [sourceId, entry.source, categoryId, now]
          );
          sourceMap.set(srcKey, sourceId);
        }

        const legacyIdToStore = existingLegacyIds.has(entry.v1Id) ? null : entry.v1Id;
        if (legacyIdToStore) existingLegacyIds.add(legacyIdToStore);

        const txId = crypto.randomUUID();
        db.run(
          `INSERT INTO transactions
           (id, type, amount_paise, account_id, to_account_id, category_id, source_id, note, occurred_at, v1_legacy_id, version, created_at, updated_at)
           VALUES (?, 'income', ?, ?, NULL, ?, ?, 'Imported from Version 1 backup', ?, ?, 1, ?, ?)`,
          [txId, entry.amountPaise, accountId, categoryId, sourceId, entry.ts, legacyIdToStore, now, now]
        );
        importedTotalPaise += entry.amountPaise;
      }

      // Optionally import V1 goal and preserve historical savings progress via virtual goal allocations
      if (importGoal && preview.goalPaise > 0) {
        const existingGoals = new Set(
          this.dbManager.query('SELECT name FROM savings_goals').map((g) => g.name)
        );
        let goalName = 'V1 Savings Goal';
        let suffix = 2;
        while (existingGoals.has(goalName)) {
          goalName = `V1 Savings Goal (${suffix++})`;
        }
        migratedGoalId = crypto.randomUUID();
        db.run(
          `INSERT INTO savings_goals (id, name, target_paise, is_archived, created_at)
           VALUES (?, ?, ?, 0, ?)`,
          [migratedGoalId, goalName, preview.goalPaise, now]
        );

        for (const entry of toImport) {
          db.run(
            `INSERT INTO goal_allocations (id, goal_id, account_id, amount_paise, note, occurred_at, created_at)
             VALUES (?, ?, ?, ?, 'Migrated V1 savings goal contribution', ?, ?)`,
            [crypto.randomUUID(), migratedGoalId, accountId, entry.amountPaise, entry.ts || now, now]
          );
          goalAllocatedPaise += entry.amountPaise;
        }
      }

      db.run(
        `INSERT INTO migration_logs (id, source_file, imported_count, skipped_count, backup_path, migrated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), filePath, toImport.length, skippedCount, backupRes.path, now]
      );
    });

    const integrity = this.dbManager.getIntegrityStatus();
    if (integrity !== 'ok') {
      throw new Error(`Post-migration integrity check failed: ${integrity}`);
    }

    const updatedAccount = this.balanceService.getAccountBalanceById(accountId);

    return {
      ok: true,
      importedCount: toImport.length,
      skippedCount,
      importedTotalPaise,
      accountId,
      accountName: updatedAccount.name,
      accountBalancePaise: updatedAccount.balance_paise,
      migratedGoalId,
      goalAllocatedPaise,
      backupPath: backupRes.path,
      integrity,
    };
  }
}

module.exports = { MigrationV1Service };
