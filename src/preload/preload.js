'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Restricted, domain-scoped preload API.
// Raw ipcRenderer, fs, path, and SQL are never exposed to the renderer.
contextBridge.exposeInMainWorld('monetra', Object.freeze({
  system: Object.freeze({
    getStatus: () => ipcRenderer.invoke('monetra:system:status'),
    ping: (nonce) => ipcRenderer.invoke('monetra:system:ping', { nonce }),
  }),
  settings: Object.freeze({
    getAll: () => ipcRenderer.invoke('monetra:settings:getAll'),
    set: (updates) => ipcRenderer.invoke('monetra:settings:set', updates),
  }),
  accounts: Object.freeze({
    list: (opts) => ipcRenderer.invoke('monetra:accounts:list', opts),
    create: (payload) => ipcRenderer.invoke('monetra:accounts:create', payload),
    update: (payload) => ipcRenderer.invoke('monetra:accounts:update', payload),
    setArchived: (id, isArchived) => ipcRenderer.invoke('monetra:accounts:archive', { id, isArchived }),
  }),
  balances: Object.freeze({
    getSummary: () => ipcRenderer.invoke('monetra:balances:summary'),
  }),
  categories: Object.freeze({
    list: (opts) => ipcRenderer.invoke('monetra:categories:list', opts),
    create: (payload) => ipcRenderer.invoke('monetra:categories:create', payload),
    update: (payload) => ipcRenderer.invoke('monetra:categories:update', payload),
    setArchived: (id, isArchived) => ipcRenderer.invoke('monetra:categories:archive', { id, isArchived }),
  }),
  sources: Object.freeze({
    list: (opts) => ipcRenderer.invoke('monetra:sources:list', opts),
    create: (payload) => ipcRenderer.invoke('monetra:sources:create', payload),
    update: (payload) => ipcRenderer.invoke('monetra:sources:update', payload),
    setArchived: (id, isArchived) => ipcRenderer.invoke('monetra:sources:archive', { id, isArchived }),
  }),
  tags: Object.freeze({
    list: () => ipcRenderer.invoke('monetra:tags:list'),
    create: (payload) => ipcRenderer.invoke('monetra:tags:create', payload),
    update: (payload) => ipcRenderer.invoke('monetra:tags:update', payload),
    deleteIfUnused: (id) => ipcRenderer.invoke('monetra:tags:delete', { id }),
  }),
  transactions: Object.freeze({
    list: (opts) => ipcRenderer.invoke('monetra:transactions:list', opts),
    create: (payload) => ipcRenderer.invoke('monetra:transactions:create', payload),
    update: (payload) => ipcRenderer.invoke('monetra:transactions:update', payload),
    reverse: (id, expectedVersion, reason = null) =>
      ipcRenderer.invoke('monetra:transactions:reverse', { id, expectedVersion, reason }),
  }),
  goals: Object.freeze({
    list: (opts) => ipcRenderer.invoke('monetra:goals:list', opts),
    create: (payload) => ipcRenderer.invoke('monetra:goals:create', payload),
    update: (payload) => ipcRenderer.invoke('monetra:goals:update', payload),
    setArchived: (id, isArchived) => ipcRenderer.invoke('monetra:goals:archive', { id, isArchived }),
    allocate: (payload) => ipcRenderer.invoke('monetra:goals:allocate', payload),
    release: (payload) => ipcRenderer.invoke('monetra:goals:release', payload),
    listAllocations: (opts) => ipcRenderer.invoke('monetra:goals:allocations:list', opts),
  }),
  budgets: Object.freeze({
    list: (monthKey, opts = {}) =>
      ipcRenderer.invoke('monetra:budgets:list', { monthKey, ...opts }),
    upsert: (payload) => ipcRenderer.invoke('monetra:budgets:upsert', payload),
    archive: (id) => ipcRenderer.invoke('monetra:budgets:archive', { id }),
  }),
  backup: Object.freeze({
    create: (opts) => ipcRenderer.invoke('monetra:backup:create', opts),
    selectAndValidate: (opts) => ipcRenderer.invoke('monetra:backup:select-validate', opts),
    restore: (filePath) => ipcRenderer.invoke('monetra:backup:restore', { filePath }),
  }),
  migrationV1: Object.freeze({
    selectAndPreview: (opts) => ipcRenderer.invoke('monetra:migration:v1:select-preview', opts),
    execute: (payload) => ipcRenderer.invoke('monetra:migration:v1:execute', payload),
  }),
  analytics: Object.freeze({
    getOverview: (opts) => ipcRenderer.invoke('monetra:analytics:overview', opts),
  }),
  calendar: Object.freeze({
    getMonth: (monthKey) => ipcRenderer.invoke('monetra:calendar:month', { monthKey }),
  }),
  reports: Object.freeze({
    generate: (params) => ipcRenderer.invoke('monetra:reports:generate', params),
    exportFile: (payload) => ipcRenderer.invoke('monetra:reports:export', payload),
  }),
  auth: Object.freeze({
    getStatus: () => ipcRenderer.invoke('monetra:auth:status'),
    verifyPin: (pin) => ipcRenderer.invoke('monetra:auth:verifyPin', { pin }),
    setPin: (payload) => ipcRenderer.invoke('monetra:auth:setPin', payload),
    removePin: (pin) => ipcRenderer.invoke('monetra:auth:removePin', { pin }),
    setAutoLock: (minutes) => ipcRenderer.invoke('monetra:auth:setAutoLock', { minutes }),
    lock: () => ipcRenderer.invoke('monetra:auth:lock'),
  }),
  storageLocations: Object.freeze({
    list: (opts) => ipcRenderer.invoke('monetra:storageLocations:list', opts),
    create: (payload) => ipcRenderer.invoke('monetra:storageLocations:create', payload),
    update: (payload) => ipcRenderer.invoke('monetra:storageLocations:update', payload),
    setArchived: (id, isArchived) => ipcRenderer.invoke('monetra:storageLocations:archive', { id, isArchived }),
  }),
  cashSavings: Object.freeze({
    save: (payload) => ipcRenderer.invoke('monetra:cashSavings:save', payload),
    getOverview: (opts) => ipcRenderer.invoke('monetra:cashSavings:overview', opts),
  }),
}));
