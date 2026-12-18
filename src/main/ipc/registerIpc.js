'use strict';

const path = require('path');
const { ipcMain, dialog } = require('electron');
const { z } = require('zod');
const { IPC_CHANNELS } = require('./channels');
const { parseTransactionAmount, parseOpeningBalance } = require('../services/money');
const { BackupService } = require('../services/backupService');
const { MigrationV1Service } = require('../services/migrationV1');
const { SettingsService, VALID_THEMES } = require('../services/settingsService');
const { AnalyticsService } = require('../services/analyticsService');
const { ReportsService } = require('../services/reportsService');
const { AuthService } = require('../services/authService');
const { StorageLocationsRepository } = require('../db/repositories/storageLocationsRepo');
const { CashSavingsService } = require('../services/cashSavingsService');
const { AccountsRepository } = require('../db/repositories/accountsRepo');
const { CategoriesRepository } = require('../db/repositories/categoriesRepo');
const { SourcesRepository } = require('../db/repositories/sourcesRepo');
const { TagsRepository } = require('../db/repositories/tagsRepo');
const { TransactionsRepository } = require('../db/repositories/transactionsRepo');
const { GoalsRepository } = require('../db/repositories/goalsRepo');
const { GoalAllocationsRepository } = require('../db/repositories/goalAllocationsRepo');
const { BudgetsRepository } = require('../db/repositories/budgetsRepo');
const { BalanceService } = require('../services/balanceService');
const { GoalAllocationService } = require('../services/goalAllocationService');
const { BudgetService } = require('../services/budgetService');

const uuid = z.string().uuid();
const moneyInput = z.union([z.string().min(1).max(32), z.number().finite()]);
const nonEmptyText = (max = 80) => z.string().trim().min(1).max(max);

const Schemas = {
  ping: z.object({ nonce: z.string().min(1).max(64) }).strict(),

  listArchived: z.object({ includeArchived: z.boolean().optional() }).strict().optional(),

  accountCreate: z.object({
    name: nonEmptyText(60),
    type: z.enum(['bank', 'cash', 'wallet', 'savings']),
    openingBalance: moneyInput.optional().default('0'),
  }).strict(),

  accountUpdate: z.object({
    id: uuid,
    name: nonEmptyText(60).optional(),
    type: z.enum(['bank', 'cash', 'wallet', 'savings']).optional(),
  }).strict(),

  archiveToggle: z.object({ id: uuid, isArchived: z.boolean() }).strict(),

  categoryList: z.object({
    type: z.enum(['income', 'expense']).nullable().optional(),
    includeArchived: z.boolean().optional(),
  }).strict().optional(),

  categoryCreate: z.object({
    name: nonEmptyText(60),
    type: z.enum(['income', 'expense']),
    icon: z.string().max(32).nullable().optional(),
    color: z.string().max(32).nullable().optional(),
  }).strict(),

  categoryUpdate: z.object({
    id: uuid,
    name: nonEmptyText(60).optional(),
    icon: z.string().max(32).nullable().optional(),
    color: z.string().max(32).nullable().optional(),
  }).strict(),

  sourceCreate: z.object({
    name: nonEmptyText(60),
    defaultCategoryId: uuid.nullable().optional(),
  }).strict(),

  sourceUpdate: z.object({
    id: uuid,
    name: nonEmptyText(60).optional(),
    defaultCategoryId: uuid.nullable().optional(),
  }).strict(),

  tagCreate: z.object({
    name: nonEmptyText(40),
    color: z.string().max(32).nullable().optional(),
  }).strict(),

  tagUpdate: z.object({
    id: uuid,
    name: nonEmptyText(40).optional(),
    color: z.string().max(32).nullable().optional(),
  }).strict(),

  idOnly: z.object({ id: uuid }).strict(),

  txList: z.object({
    type: z.enum(['income', 'expense', 'transfer']).nullable().optional(),
    accountId: uuid.nullable().optional(),
    categoryId: uuid.nullable().optional(),
    sourceId: uuid.nullable().optional(),
    tagId: uuid.nullable().optional(),
    search: z.string().max(100).nullable().optional(),
    sortBy: z.enum(['date_desc', 'date_asc', 'amount_desc', 'amount_asc']).optional(),
    fromTs: z.number().int().nullable().optional(),
    toTs: z.number().int().nullable().optional(),
    includeReversed: z.boolean().optional(),
    limit: z.number().int().min(1).max(1000).optional(),
    offset: z.number().int().min(0).optional(),
  }).strict().optional(),

  txReverse: z.object({
    id: uuid,
    expectedVersion: z.number().int().min(1),
    reason: z.string().max(200).nullable().optional(),
  }).strict(),

  txCreate: z.object({
    type: z.enum(['income', 'expense', 'transfer']),
    amount: moneyInput,
    accountId: uuid,
    toAccountId: uuid.nullable().optional(),
    categoryId: uuid.nullable().optional(),
    sourceId: uuid.nullable().optional(),
    storageLocationId: uuid.nullable().optional(),
    denominationJson: z.string().max(1000).nullable().optional(),
    note: z.string().max(300).nullable().optional(),
    occurredAt: z.number().int().nullable().optional(),
    tagIds: z.array(uuid).max(20).optional(),
  }).strict(),

  txUpdate: z.object({
    id: uuid,
    expectedVersion: z.number().int().min(1),
    type: z.enum(['income', 'expense', 'transfer']).optional(),
    amount: moneyInput.optional(),
    accountId: uuid.optional(),
    toAccountId: uuid.nullable().optional(),
    categoryId: uuid.nullable().optional(),
    sourceId: uuid.nullable().optional(),
    storageLocationId: uuid.nullable().optional(),
    denominationJson: z.string().max(1000).nullable().optional(),
    note: z.string().max(300).nullable().optional(),
    occurredAt: z.number().int().nullable().optional(),
    tagIds: z.array(uuid).max(20).optional(),
  }).strict(),

  goalCreate: z.object({
    name: nonEmptyText(80),
    targetAmount: moneyInput,
    deadlineAt: z.number().int().nullable().optional(),
    color: z.string().max(32).nullable().optional(),
  }).strict(),

  goalUpdate: z.object({
    id: uuid,
    name: nonEmptyText(80).optional(),
    targetAmount: moneyInput.optional(),
    deadlineAt: z.number().int().nullable().optional(),
    color: z.string().max(32).nullable().optional(),
  }).strict(),

  goalMove: z.object({
    goalId: uuid,
    accountId: uuid,
    amount: moneyInput,
    note: z.string().max(300).nullable().optional(),
    occurredAt: z.number().int().optional(),
  }).strict(),

  goalAllocList: z.object({
    goalId: uuid.nullable().optional(),
    accountId: uuid.nullable().optional(),
  }).strict().optional(),

  budgetList: z.object({
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    includeArchived: z.boolean().optional(),
  }).strict(),

  budgetUpsert: z.object({
    categoryId: uuid.nullable().optional().default(null),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    limitAmount: moneyInput,
  }).strict(),

  optionalFilePath: z.object({
    filePath: z.string().min(1).max(500).optional(),
  }).strict().optional(),

  requiredFilePath: z.object({
    filePath: z.string().min(1).max(500),
  }).strict(),

  migrationExecute: z.object({
    filePath: z.string().min(1).max(500),
    selectedIndices: z.array(z.number().int().min(0)).nullable().optional(),
    includeDuplicates: z.boolean().optional(),
    targetAccountName: nonEmptyText(60).optional(),
    importGoal: z.boolean().optional(),
  }).strict(),

  settingsSet: z.object({
    theme: z.enum(VALID_THEMES).optional(),
    userName: z.string().trim().max(40).optional(),
    sidebarCollapsed: z.boolean().optional(),
  }).strict(),

  analyticsOverview: z.object({
    fromTs: z.number().int().nullable().optional(),
    toTs: z.number().int().nullable().optional(),
    accountId: uuid.nullable().optional(),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
  }).strict().optional(),

  reportGenerate: z.object({
    mode: z.enum(['monthly', 'yearly', 'custom']).optional(),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
    year: z.number().int().min(1970).max(2100).nullable().optional(),
    fromTs: z.number().int().nullable().optional(),
    toTs: z.number().int().nullable().optional(),
  }).strict().optional(),

  reportExport: z.object({
    reportParams: z.object({
      mode: z.enum(['monthly', 'yearly', 'custom']).optional(),
      monthKey: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
      year: z.number().int().min(1970).max(2100).nullable().optional(),
      fromTs: z.number().int().nullable().optional(),
      toTs: z.number().int().nullable().optional(),
    }).strict().optional(),
    format: z.enum(['csv', 'json', 'txt', 'pdf']),
    filePath: z.string().min(1).max(500).optional(),
  }).strict(),

  authSetPin: z.object({
    newPin: z.string().regex(/^\d{4,12}$/),
    currentPin: z.string().regex(/^\d{4,12}$/).nullable().optional(),
    autoLockMinutes: z.number().int().min(0).max(120).optional(),
  }).strict(),

  authPinOnly: z.object({
    pin: z.string().regex(/^\d{4,12}$/),
  }).strict(),

  authAutoLock: z.object({
    minutes: z.number().int().min(0).max(120),
  }).strict(),

  storageLocCreate: z.object({
    name: nonEmptyText(60),
    accountId: uuid.nullable().optional(),
  }).strict(),

  storageLocUpdate: z.object({
    id: uuid,
    name: nonEmptyText(60).optional(),
    accountId: uuid.nullable().optional(),
  }).strict(),

  cashSavingsSave: z.object({
    denominations: z.record(z.string(), z.union([z.number(), z.string()])),
    unclassifiedPaise: z.number().int().min(0).max(99).optional().default(0),
    storageLocationId: uuid,
    accountId: uuid.nullable().optional(),
    note: z.string().max(300).nullable().optional(),
    occurredAt: z.number().int().nullable().optional(),
  }).strict(),

  cashOverviewOpts: z.object({
    includeReversed: z.boolean().optional(),
  }).strict().optional(),
};

function parseWith(schema, raw) {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid IPC payload: ${parsed.error.issues[0]?.message || 'validation failed'}`);
  }
  return parsed.data;
}

function createSenderValidator(getMainWindow, expectedUrl) {
  return function validateSender(event) {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) {
      throw new Error('IPC rejected: main window unavailable');
    }
    const frame = event.senderFrame;
    if (!frame) {
      throw new Error('IPC rejected: missing senderFrame');
    }
    if (frame.parent !== null || frame !== win.webContents.mainFrame) {
      throw new Error('IPC rejected: subframe access is forbidden');
    }
    if (frame.url !== expectedUrl) {
      throw new Error(`IPC rejected: unexpected frame URL (${frame.url})`);
    }
  };
}

function buildServices(dbManager, userDataPath = '') {
  const accountsRepo = new AccountsRepository(dbManager);
  const categoriesRepo = new CategoriesRepository(dbManager);
  const sourcesRepo = new SourcesRepository(dbManager);
  const tagsRepo = new TagsRepository(dbManager);
  const transactionsRepo = new TransactionsRepository(dbManager);
  const goalsRepo = new GoalsRepository(dbManager);
  const goalAllocationsRepo = new GoalAllocationsRepository(dbManager);
  const budgetsRepo = new BudgetsRepository(dbManager);

  const balanceService = new BalanceService(dbManager, accountsRepo, goalAllocationsRepo);
  const goalAllocationService = new GoalAllocationService(goalsRepo, goalAllocationsRepo, balanceService);
  const budgetService = new BudgetService(dbManager, budgetsRepo, categoriesRepo);
  const backupsDir = userDataPath ? path.join(userDataPath, 'backups') : path.join(process.cwd(), 'backups');
  const backupService = new BackupService(dbManager, backupsDir, '2.0.0');
  const migrationV1Service = new MigrationV1Service(dbManager, backupService, balanceService);
  const settingsService = new SettingsService(dbManager);
  const analyticsService = new AnalyticsService(dbManager, balanceService, goalAllocationService, budgetService);
  const reportsService = new ReportsService(dbManager, balanceService, goalAllocationService, budgetService);
  const authService = new AuthService(dbManager);
  const storageLocationsRepo = new StorageLocationsRepository(dbManager);
  const cashSavingsService = new CashSavingsService(dbManager, storageLocationsRepo, balanceService);

  return {
    accountsRepo,
    categoriesRepo,
    sourcesRepo,
    tagsRepo,
    transactionsRepo,
    goalsRepo,
    goalAllocationsRepo,
    budgetsRepo,
    balanceService,
    goalAllocationService,
    budgetService,
    backupService,
    migrationV1Service,
    settingsService,
    analyticsService,
    reportsService,
    authService,
    storageLocationsRepo,
    cashSavingsService,
  };
}

function createHandlers({ dbManager, userDataPath, services, getMainWindow }) {
  const s = services || buildServices(dbManager, userDataPath);

  return {
    [IPC_CHANNELS.SYSTEM_STATUS]: () => ({
      app: 'Monetra',
      version: '2.0.0',
      userDataPath,
      integrity: dbManager.getIntegrityStatus(),
      electronVersion: process.versions.electron,
      nodeVersion: process.versions.node,
    }),

    [IPC_CHANNELS.SYSTEM_ECHO_PING]: (raw) => {
      const data = parseWith(Schemas.ping, raw);
      return { ok: true, nonce: data.nonce };
    },

    // Settings
    [IPC_CHANNELS.SETTINGS_GET_ALL]: () => s.settingsService.getAll(),
    [IPC_CHANNELS.SETTINGS_SET]: (raw) => {
      const data = parseWith(Schemas.settingsSet, raw);
      return s.settingsService.setMany(data);
    },

    // Accounts & Balances
    [IPC_CHANNELS.ACCOUNTS_LIST]: (raw) => {
      const opts = parseWith(Schemas.listArchived, raw) || {};
      return s.balanceService.getAccountBalances({ includeArchived: opts.includeArchived ?? true });
    },
    [IPC_CHANNELS.ACCOUNTS_CREATE]: (raw) => {
      const data = parseWith(Schemas.accountCreate, raw);
      const openingBalancePaise = parseOpeningBalance(data.openingBalance);
      return s.accountsRepo.create({
        name: data.name,
        type: data.type,
        openingBalancePaise,
      });
    },
    [IPC_CHANNELS.ACCOUNTS_UPDATE]: (raw) => {
      const data = parseWith(Schemas.accountUpdate, raw);
      return s.accountsRepo.update(data.id, data);
    },
    [IPC_CHANNELS.ACCOUNTS_ARCHIVE]: (raw) => {
      const data = parseWith(Schemas.archiveToggle, raw);
      return s.accountsRepo.setArchived(data.id, data.isArchived);
    },
    [IPC_CHANNELS.BALANCES_SUMMARY]: () => s.balanceService.getTotalSummary(),

    // Categories
    [IPC_CHANNELS.CATEGORIES_LIST]: (raw) => {
      const opts = parseWith(Schemas.categoryList, raw) || {};
      return s.categoriesRepo.list(opts);
    },
    [IPC_CHANNELS.CATEGORIES_CREATE]: (raw) => {
      const data = parseWith(Schemas.categoryCreate, raw);
      return s.categoriesRepo.create(data);
    },
    [IPC_CHANNELS.CATEGORIES_UPDATE]: (raw) => {
      const data = parseWith(Schemas.categoryUpdate, raw);
      return s.categoriesRepo.update(data.id, data);
    },
    [IPC_CHANNELS.CATEGORIES_ARCHIVE]: (raw) => {
      const data = parseWith(Schemas.archiveToggle, raw);
      return s.categoriesRepo.setArchived(data.id, data.isArchived);
    },

    // Sources
    [IPC_CHANNELS.SOURCES_LIST]: (raw) => {
      const opts = parseWith(Schemas.listArchived, raw) || {};
      return s.sourcesRepo.list(opts);
    },
    [IPC_CHANNELS.SOURCES_CREATE]: (raw) => {
      const data = parseWith(Schemas.sourceCreate, raw);
      return s.sourcesRepo.create(data);
    },
    [IPC_CHANNELS.SOURCES_UPDATE]: (raw) => {
      const data = parseWith(Schemas.sourceUpdate, raw);
      return s.sourcesRepo.update(data.id, data);
    },
    [IPC_CHANNELS.SOURCES_ARCHIVE]: (raw) => {
      const data = parseWith(Schemas.archiveToggle, raw);
      return s.sourcesRepo.setArchived(data.id, data.isArchived);
    },

    // Tags
    [IPC_CHANNELS.TAGS_LIST]: () => s.tagsRepo.list(),
    [IPC_CHANNELS.TAGS_CREATE]: (raw) => {
      const data = parseWith(Schemas.tagCreate, raw);
      return s.tagsRepo.create(data);
    },
    [IPC_CHANNELS.TAGS_UPDATE]: (raw) => {
      const data = parseWith(Schemas.tagUpdate, raw);
      return s.tagsRepo.update(data.id, data);
    },
    [IPC_CHANNELS.TAGS_DELETE]: (raw) => {
      const data = parseWith(Schemas.idOnly, raw);
      return s.tagsRepo.deleteIfUnused(data.id);
    },

    // Transactions
    [IPC_CHANNELS.TRANSACTIONS_LIST]: (raw) => {
      const opts = parseWith(Schemas.txList, raw) || {};
      return s.transactionsRepo.list(opts);
    },
    [IPC_CHANNELS.TRANSACTIONS_CREATE]: async (raw) => {
      const data = parseWith(Schemas.txCreate, raw);
      const amountPaise = parseTransactionAmount(data.amount);
      if (data.type === 'transfer') {
        if (!data.toAccountId || data.toAccountId === data.accountId) {
          throw new Error('Transfer requires distinct source and destination accounts');
        }
        const srcAcc = s.balanceService.getAccountBalanceById(data.accountId);
        if (!srcAcc) throw new Error('Source account not found');
        if (amountPaise > srcAcc.balance_paise) {
          throw new Error('Insufficient balance in source account for transfer');
        }
      } else if (data.type === 'expense') {
        const acc = s.balanceService.getAccountBalanceById(data.accountId);
        if (!acc) throw new Error('Account not found');
        if (amountPaise > acc.balance_paise) {
          throw new Error('Insufficient balance in selected account for expense');
        }
      }
      return s.transactionsRepo.create({ ...data, amountPaise });
    },
    [IPC_CHANNELS.TRANSACTIONS_UPDATE]: (raw) => {
      const data = parseWith(Schemas.txUpdate, raw);
      const amountPaise = data.amount !== undefined ? parseTransactionAmount(data.amount) : undefined;
      return s.transactionsRepo.update(data.id, { ...data, amountPaise });
    },
    [IPC_CHANNELS.TRANSACTIONS_REVERSE]: (raw) => {
      const data = parseWith(Schemas.txReverse, raw);
      return s.transactionsRepo.reverseById(data.id, data.reason ?? null, data.expectedVersion);
    },

    // Goals & Allocations
    [IPC_CHANNELS.GOALS_LIST]: (raw) => {
      const opts = parseWith(Schemas.listArchived, raw) || {};
      return s.goalAllocationService.listGoalsWithProgress(opts);
    },
    [IPC_CHANNELS.GOALS_CREATE]: (raw) => {
      const data = parseWith(Schemas.goalCreate, raw);
      const targetPaise = parseTransactionAmount(data.targetAmount);
      return s.goalsRepo.create({ ...data, targetPaise });
    },
    [IPC_CHANNELS.GOALS_UPDATE]: (raw) => {
      const data = parseWith(Schemas.goalUpdate, raw);
      const targetPaise = data.targetAmount !== undefined ? parseTransactionAmount(data.targetAmount) : undefined;
      return s.goalsRepo.update(data.id, { ...data, targetPaise });
    },
    [IPC_CHANNELS.GOALS_ARCHIVE]: (raw) => {
      const data = parseWith(Schemas.archiveToggle, raw);
      return s.goalsRepo.setArchived(data.id, data.isArchived);
    },
    [IPC_CHANNELS.GOALS_ALLOCATE]: (raw) => {
      const data = parseWith(Schemas.goalMove, raw);
      return s.goalAllocationService.allocate(data);
    },
    [IPC_CHANNELS.GOALS_RELEASE]: (raw) => {
      const data = parseWith(Schemas.goalMove, raw);
      return s.goalAllocationService.release(data);
    },
    [IPC_CHANNELS.GOALS_ALLOCATIONS_LIST]: (raw) => {
      const opts = parseWith(Schemas.goalAllocList, raw) || {};
      return s.goalAllocationsRepo.list(opts);
    },

    // Budgets
    [IPC_CHANNELS.BUDGETS_LIST]: (raw) => {
      const data = parseWith(Schemas.budgetList, raw);
      return s.budgetService.listBudgetsWithSpending(data.monthKey, {
        includeArchived: data.includeArchived ?? false,
      });
    },
    [IPC_CHANNELS.BUDGETS_UPSERT]: (raw) => {
      const data = parseWith(Schemas.budgetUpsert, raw);
      const limitPaise = parseTransactionAmount(data.limitAmount);
      return s.budgetsRepo.upsert({
        categoryId: data.categoryId,
        monthKey: data.monthKey,
        limitPaise,
      });
    },
    [IPC_CHANNELS.BUDGETS_ARCHIVE]: (raw) => {
      const data = parseWith(Schemas.idOnly, raw);
      return s.budgetsRepo.archiveById(data.id);
    },

    // Backup & Restore
    [IPC_CHANNELS.BACKUP_CREATE]: async (raw) => {
      const data = parseWith(Schemas.optionalFilePath, raw) || {};
      let targetPath = data.filePath;
      if (!targetPath && getMainWindow) {
        const res = await dialog.showSaveDialog(getMainWindow(), {
          title: 'Save Monetra Database Backup',
          defaultPath: `monetra-backup-${new Date().toISOString().slice(0, 10)}.monetra-backup.json`,
          filters: [{ name: 'Monetra Backup', extensions: ['json'] }],
        });
        if (res.canceled || !res.filePath) return { cancelled: true };
        targetPath = res.filePath;
      }
      return s.backupService.createBackup(targetPath || null);
    },

    [IPC_CHANNELS.BACKUP_SELECT_VALIDATE]: async (raw) => {
      const data = parseWith(Schemas.optionalFilePath, raw) || {};
      let filePath = data.filePath;
      if (!filePath && getMainWindow) {
        const res = await dialog.showOpenDialog(getMainWindow(), {
          title: 'Select Monetra Backup to Restore',
          properties: ['openFile'],
          filters: [{ name: 'Monetra Backup', extensions: ['json'] }],
        });
        if (res.canceled || !res.filePaths?.[0]) return { cancelled: true };
        filePath = res.filePaths[0];
      }
      if (!filePath) throw new Error('Backup file path is required');
      const check = s.backupService.validateBackupFile(filePath);
      return { cancelled: false, filePath, metadata: check.metadata };
    },

    [IPC_CHANNELS.BACKUP_RESTORE]: (raw) => {
      const data = parseWith(Schemas.requiredFilePath, raw);
      return s.backupService.restoreFromBackup(data.filePath);
    },

    // Version 1 JSON Migration
    [IPC_CHANNELS.MIGRATION_V1_SELECT_PREVIEW]: async (raw) => {
      const data = parseWith(Schemas.optionalFilePath, raw) || {};
      let filePath = data.filePath;
      if (!filePath && getMainWindow) {
        const res = await dialog.showOpenDialog(getMainWindow(), {
          title: 'Select Version 1 (My Savings) JSON Backup',
          properties: ['openFile'],
          filters: [{ name: 'JSON Backup', extensions: ['json'] }],
        });
        if (res.canceled || !res.filePaths?.[0]) return { cancelled: true };
        filePath = res.filePaths[0];
      }
      if (!filePath) throw new Error('Version 1 JSON file path is required');
      const preview = s.migrationV1Service.previewV1Backup(filePath);
      return { cancelled: false, preview };
    },

    [IPC_CHANNELS.MIGRATION_V1_EXECUTE]: (raw) => {
      const data = parseWith(Schemas.migrationExecute, raw);
      return s.migrationV1Service.executeV1Migration(data);
    },

    // Analytics
    [IPC_CHANNELS.ANALYTICS_OVERVIEW]: (raw) => {
      const opts = parseWith(Schemas.analyticsOverview, raw) || {};
      return s.analyticsService.getOverview(opts);
    },

    // Calendar & Reports
    [IPC_CHANNELS.CALENDAR_MONTH]: (raw) => {
      const data = parseWith(Schemas.budgetList, { monthKey: raw?.monthKey });
      return s.reportsService.getCalendarMonth(data.monthKey);
    },
    [IPC_CHANNELS.REPORTS_GENERATE]: (raw) => {
      const opts = parseWith(Schemas.reportGenerate, raw) || {};
      return s.reportsService.generateReport(opts);
    },
    [IPC_CHANNELS.REPORTS_EXPORT]: async (raw) => {
      const data = parseWith(Schemas.reportExport, raw);
      let targetPath = data.filePath;
      if (!targetPath && getMainWindow) {
        const ext = data.format;
        const res = await dialog.showSaveDialog(getMainWindow(), {
          title: `Export Monetra Report (${ext.toUpperCase()})`,
          defaultPath: `monetra-report-${new Date().toISOString().slice(0, 10)}.${ext}`,
          filters: [{ name: `${ext.toUpperCase()} Report`, extensions: [ext] }],
        });
        if (res.canceled || !res.filePath) return { cancelled: true };
        targetPath = res.filePath;
      }
      if (!targetPath) throw new Error('Export file path is required');
      return s.reportsService.exportReport({
        reportParams: data.reportParams || {},
        format: data.format,
        targetPath,
      });
    },

    // Auth / PIN Lock
    [IPC_CHANNELS.AUTH_STATUS]: () => s.authService.getStatus(),
    [IPC_CHANNELS.AUTH_VERIFY_PIN]: (raw) => {
      const data = parseWith(Schemas.authPinOnly, raw);
      return s.authService.verifyPin(data.pin);
    },
    [IPC_CHANNELS.AUTH_SET_PIN]: (raw) => {
      const data = parseWith(Schemas.authSetPin, raw);
      return s.authService.setPin(data);
    },
    [IPC_CHANNELS.AUTH_REMOVE_PIN]: (raw) => {
      const data = parseWith(Schemas.authPinOnly, raw);
      return s.authService.removePin(data.pin);
    },
    [IPC_CHANNELS.AUTH_SET_AUTOLOCK]: (raw) => {
      const data = parseWith(Schemas.authAutoLock, raw);
      return s.authService.setAutoLockMinutes(data.minutes);
    },
    [IPC_CHANNELS.AUTH_LOCK]: () => s.authService.lock(),

    // Storage Locations & Quick Cash Savings
    [IPC_CHANNELS.STORAGE_LOCATIONS_LIST]: (raw) => {
      const opts = parseWith(Schemas.listArchived, raw) || {};
      return s.storageLocationsRepo.list(opts);
    },
    [IPC_CHANNELS.STORAGE_LOCATIONS_CREATE]: (raw) => {
      const data = parseWith(Schemas.storageLocCreate, raw);
      return s.storageLocationsRepo.create(data);
    },
    [IPC_CHANNELS.STORAGE_LOCATIONS_UPDATE]: (raw) => {
      const data = parseWith(Schemas.storageLocUpdate, raw);
      return s.storageLocationsRepo.update(data.id, data);
    },
    [IPC_CHANNELS.STORAGE_LOCATIONS_ARCHIVE]: (raw) => {
      const data = parseWith(Schemas.archiveToggle, raw);
      return s.storageLocationsRepo.setArchived(data.id, data.isArchived);
    },
    [IPC_CHANNELS.CASH_SAVINGS_SAVE]: async (raw) => {
      const data = parseWith(Schemas.cashSavingsSave, raw);
      return s.cashSavingsService.saveCashEntry({
        ...data,
        occurredAt: data.occurredAt ?? Date.now(),
      });
    },
    [IPC_CHANNELS.CASH_SAVINGS_OVERVIEW]: (raw) => {
      const opts = parseWith(Schemas.cashOverviewOpts, raw) || {};
      return s.cashSavingsService.getMySavingsOverview(opts);
    },
  };
}

const PUBLIC_CHANNELS = new Set([
  IPC_CHANNELS.SYSTEM_STATUS,
  IPC_CHANNELS.SYSTEM_ECHO_PING,
  IPC_CHANNELS.SETTINGS_GET_ALL,
  IPC_CHANNELS.AUTH_STATUS,
  IPC_CHANNELS.AUTH_VERIFY_PIN,
  IPC_CHANNELS.AUTH_LOCK,
]);

function registerIpc({ getMainWindow, expectedRendererUrl, dbManager, userDataPath }) {
  const validateSender = createSenderValidator(getMainWindow, expectedRendererUrl);
  const services = buildServices(dbManager, userDataPath);
  const handlers = createHandlers({ dbManager, userDataPath, getMainWindow, services });

  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, rawPayload) => {
      validateSender(event);
      if (!PUBLIC_CHANNELS.has(channel) && services.authService.isLocked()) {
        throw new Error('Application is locked. Unlock with your PIN to access financial data.');
      }
      return handler(rawPayload);
    });
  }
}

module.exports = {
  registerIpc,
  createSenderValidator,
  buildServices,
  createHandlers,
  PUBLIC_CHANNELS,
};
