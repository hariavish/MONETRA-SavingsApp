'use strict';

const SCHEMA_VERSION = 3;

/**
 * Monetra Version 2.0 SQLite Schema.
 * - All monetary values are stored as INTEGER paise.
 * - Consistent `is_archived` naming across archivable entities.
 * - `ON DELETE RESTRICT` protects historical transactions, budgets, and balances.
 */
const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA user_version = ${SCHEMA_VERSION};

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK(type IN ('bank', 'cash', 'wallet', 'savings')),
  opening_balance_paise INTEGER NOT NULL DEFAULT 0 CHECK(opening_balance_paise >= 0),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
  icon TEXT,
  color TEXT,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0, 1)),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
  created_at INTEGER NOT NULL,
  UNIQUE(name, type)
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  default_category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS savings_goals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  target_paise INTEGER NOT NULL CHECK(target_paise > 0),
  deadline_at INTEGER,
  color TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS storage_locations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  account_id TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0, 1)),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('income', 'expense', 'transfer')),
  amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  to_account_id TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  source_id TEXT REFERENCES sources(id) ON DELETE RESTRICT,
  note TEXT,
  occurred_at INTEGER,
  v1_legacy_id TEXT UNIQUE,
  storage_location_id TEXT REFERENCES storage_locations(id) ON DELETE RESTRICT,
  denomination_json TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
  is_reversed INTEGER NOT NULL DEFAULT 0 CHECK(is_reversed IN (0, 1)),
  reversed_at INTEGER,
  reversal_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK(
    (type = 'transfer' AND to_account_id IS NOT NULL AND to_account_id != account_id AND category_id IS NULL)
    OR (type IN ('income', 'expense') AND to_account_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS transaction_tags (
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE RESTRICT,
  PRIMARY KEY (transaction_id, tag_id)
);

CREATE TABLE IF NOT EXISTS goal_allocations (
  id TEXT PRIMARY KEY,
  goal_id TEXT NOT NULL REFERENCES savings_goals(id) ON DELETE RESTRICT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  amount_paise INTEGER NOT NULL CHECK(amount_paise != 0),
  note TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY,
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  month_key TEXT NOT NULL,
  limit_paise INTEGER NOT NULL CHECK(limit_paise > 0),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
  archived_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS migration_logs (
  id TEXT PRIMARY KEY,
  source_file TEXT NOT NULL,
  imported_count INTEGER NOT NULL,
  skipped_count INTEGER NOT NULL,
  backup_path TEXT NOT NULL,
  migrated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tx_occurred_at ON transactions(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_type_occurred ON transactions(type, occurred_at);
CREATE INDEX IF NOT EXISTS idx_tx_reversed ON transactions(is_reversed);
CREATE INDEX IF NOT EXISTS idx_tx_storage_loc ON transactions(storage_location_id);
CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions(account_id, to_account_id);
CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions(category_id);
CREATE INDEX IF NOT EXISTS idx_tx_source ON transactions(source_id);
CREATE INDEX IF NOT EXISTS idx_goal_alloc_goal ON goal_allocations(goal_id);
CREATE INDEX IF NOT EXISTS idx_goal_alloc_account ON goal_allocations(account_id);
CREATE INDEX IF NOT EXISTS idx_budgets_month ON budgets(month_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_active_cat_month ON budgets(category_id, month_key) WHERE category_id IS NOT NULL AND is_archived = 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_active_overall_month ON budgets(month_key) WHERE category_id IS NULL AND is_archived = 0;
`;

const REQUIRED_TABLES = [
  'accounts',
  'categories',
  'sources',
  'tags',
  'savings_goals',
  'transactions',
  'transaction_tags',
  'goal_allocations',
  'budgets',
  'app_settings',
  'migration_logs',
];

module.exports = { SCHEMA_SQL, REQUIRED_TABLES, SCHEMA_VERSION };
