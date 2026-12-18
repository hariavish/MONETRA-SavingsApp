'use strict';

const IPC_CHANNELS = Object.freeze({
  SYSTEM_STATUS: 'monetra:system:status',
  SYSTEM_ECHO_PING: 'monetra:system:ping',

  SETTINGS_GET_ALL: 'monetra:settings:getAll',
  SETTINGS_SET: 'monetra:settings:set',

  ACCOUNTS_LIST: 'monetra:accounts:list',
  ACCOUNTS_CREATE: 'monetra:accounts:create',
  ACCOUNTS_UPDATE: 'monetra:accounts:update',
  ACCOUNTS_ARCHIVE: 'monetra:accounts:archive',

  BALANCES_SUMMARY: 'monetra:balances:summary',

  CATEGORIES_LIST: 'monetra:categories:list',
  CATEGORIES_CREATE: 'monetra:categories:create',
  CATEGORIES_UPDATE: 'monetra:categories:update',
  CATEGORIES_ARCHIVE: 'monetra:categories:archive',

  SOURCES_LIST: 'monetra:sources:list',
  SOURCES_CREATE: 'monetra:sources:create',
  SOURCES_UPDATE: 'monetra:sources:update',
  SOURCES_ARCHIVE: 'monetra:sources:archive',

  TAGS_LIST: 'monetra:tags:list',
  TAGS_CREATE: 'monetra:tags:create',
  TAGS_UPDATE: 'monetra:tags:update',
  TAGS_DELETE: 'monetra:tags:delete',

  TRANSACTIONS_LIST: 'monetra:transactions:list',
  TRANSACTIONS_CREATE: 'monetra:transactions:create',
  TRANSACTIONS_UPDATE: 'monetra:transactions:update',
  TRANSACTIONS_REVERSE: 'monetra:transactions:reverse',

  GOALS_LIST: 'monetra:goals:list',
  GOALS_CREATE: 'monetra:goals:create',
  GOALS_UPDATE: 'monetra:goals:update',
  GOALS_ARCHIVE: 'monetra:goals:archive',
  GOALS_ALLOCATE: 'monetra:goals:allocate',
  GOALS_RELEASE: 'monetra:goals:release',
  GOALS_ALLOCATIONS_LIST: 'monetra:goals:allocations:list',

  BUDGETS_LIST: 'monetra:budgets:list',
  BUDGETS_UPSERT: 'monetra:budgets:upsert',
  BUDGETS_ARCHIVE: 'monetra:budgets:archive',

  BACKUP_CREATE: 'monetra:backup:create',
  BACKUP_SELECT_VALIDATE: 'monetra:backup:select-validate',
  BACKUP_RESTORE: 'monetra:backup:restore',

  MIGRATION_V1_SELECT_PREVIEW: 'monetra:migration:v1:select-preview',
  MIGRATION_V1_EXECUTE: 'monetra:migration:v1:execute',

  ANALYTICS_OVERVIEW: 'monetra:analytics:overview',

  CALENDAR_MONTH: 'monetra:calendar:month',
  REPORTS_GENERATE: 'monetra:reports:generate',
  REPORTS_EXPORT: 'monetra:reports:export',

  AUTH_STATUS: 'monetra:auth:status',
  AUTH_SET_PIN: 'monetra:auth:setPin',
  AUTH_VERIFY_PIN: 'monetra:auth:verifyPin',
  AUTH_REMOVE_PIN: 'monetra:auth:removePin',
  AUTH_SET_AUTOLOCK: 'monetra:auth:setAutoLock',
  AUTH_LOCK: 'monetra:auth:lock',

  STORAGE_LOCATIONS_LIST: 'monetra:storageLocations:list',
  STORAGE_LOCATIONS_CREATE: 'monetra:storageLocations:create',
  STORAGE_LOCATIONS_UPDATE: 'monetra:storageLocations:update',
  STORAGE_LOCATIONS_ARCHIVE: 'monetra:storageLocations:archive',

  CASH_SAVINGS_SAVE: 'monetra:cashSavings:save',
  CASH_SAVINGS_OVERVIEW: 'monetra:cashSavings:overview',
});

module.exports = { IPC_CHANNELS };
