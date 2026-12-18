'use strict';

const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const { SCHEMA_SQL, REQUIRED_TABLES, SCHEMA_VERSION } = require('./schema');

class DatabaseConsistencyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DatabaseConsistencyError';
  }
}

class DatabaseManager {
  /**
   * @param {string} dbPath Absolute path to monetra.db
   * @param {object} [options] Optional hooks for testing (e.g. persistHook)
   */
  constructor(dbPath, options = {}) {
    this.dbPath = dbPath;
    this.tmpPath = `${dbPath}.tmp`;
    this.bakPath = `${dbPath}.bak`;
    this.SQL = null;
    this.db = null;
    this.lastPersistedBytes = null;
    this.consistencyError = null;
    this._writeQueue = Promise.resolve();
    this._persistHook = options.persistHook || null;
  }

  async init() {
    this.SQL = await initSqlJs({
      locateFile: (file) => path.join(path.dirname(require.resolve('sql.js')), file),
    });

    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    const loaded = this._recoverOrLoadInitialBytes();

    if (loaded) {
      this.db = new this.SQL.Database(loaded);
      this.db.run('PRAGMA foreign_keys = ON;');
      this._ensureSchemaMigrations();
      this.db.run(SCHEMA_SQL);
      this.lastPersistedBytes = new Uint8Array(loaded);
    } else {
      this.db = new this.SQL.Database();
      this.db.run(SCHEMA_SQL);
      await this._persistNow();
    }

    return this;
  }

  _ensureSchemaMigrations() {
    const txColsRes = this.db.exec('PRAGMA table_info(transactions);');
    const txCols = new Set((txColsRes?.[0]?.values || []).map((r) => r[1]));
    if (txCols.size > 0) {
      if (!txCols.has('storage_location_id')) {
        this.db.run('ALTER TABLE transactions ADD COLUMN storage_location_id TEXT REFERENCES storage_locations(id) ON DELETE RESTRICT;');
      }
      if (!txCols.has('denomination_json')) {
        this.db.run('ALTER TABLE transactions ADD COLUMN denomination_json TEXT;');
      }
      if (!txCols.has('version')) {
        this.db.run('ALTER TABLE transactions ADD COLUMN version INTEGER NOT NULL DEFAULT 1;');
      }
      if (!txCols.has('is_reversed')) {
        this.db.run('ALTER TABLE transactions ADD COLUMN is_reversed INTEGER NOT NULL DEFAULT 0 CHECK(is_reversed IN (0, 1));');
      }
      if (!txCols.has('reversed_at')) {
        this.db.run('ALTER TABLE transactions ADD COLUMN reversed_at INTEGER;');
      }
      if (!txCols.has('reversal_reason')) {
        this.db.run('ALTER TABLE transactions ADD COLUMN reversal_reason TEXT;');
      }
    }

    // Check if budgets table requires transactional rebuild to drop inline UNIQUE(category_id, month_key)
    const budgetSqlRes = this.db.exec("SELECT sql FROM sqlite_master WHERE type='table' AND name='budgets';");
    const budgetSql = budgetSqlRes?.[0]?.values?.[0]?.[0] || '';
    const budgetColsRes = this.db.exec('PRAGMA table_info(budgets);');
    const budgetCols = new Set((budgetColsRes?.[0]?.values || []).map((r) => r[1]));

    if (budgetCols.size > 0 && (!budgetCols.has('is_archived') || /UNIQUE\s*\(/i.test(budgetSql))) {
      this.db.run('BEGIN IMMEDIATE;');
      try {
        this.db.run(`
          CREATE TABLE budgets_new (
            id TEXT PRIMARY KEY,
            category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
            month_key TEXT NOT NULL,
            limit_paise INTEGER NOT NULL CHECK(limit_paise > 0),
            is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
            archived_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          );
        `);
        this.db.run(`
          INSERT INTO budgets_new (id, category_id, month_key, limit_paise, is_archived, archived_at, created_at, updated_at)
          SELECT id, category_id, month_key, limit_paise, 0, NULL, created_at, created_at FROM budgets;
        `);
        this.db.run('DROP TABLE budgets;');
        this.db.run('ALTER TABLE budgets_new RENAME TO budgets;');
        this.db.run('DROP INDEX IF EXISTS idx_budgets_overall_month;');
        this.db.run('COMMIT;');
      } catch (err) {
        try { this.db.run('ROLLBACK;'); } catch {}
        throw err;
      }
    }
  }

  _verifyBytes(bytes, requireSchema = true) {
    if (!bytes || bytes.length === 0) return false;
    let probe = null;
    try {
      probe = new this.SQL.Database(bytes);
      const res = probe.exec('PRAGMA integrity_check;');
      const ok = res?.[0]?.values?.[0]?.[0] === 'ok';
      if (!ok) return false;

      if (requireSchema) {
        const tblRes = probe.exec("SELECT name FROM sqlite_master WHERE type='table';");
        const existing = new Set((tblRes?.[0]?.values || []).map((r) => r[0]));
        for (const req of REQUIRED_TABLES) {
          if (!existing.has(req)) return false;
        }
      }
      return true;
    } catch {
      return false;
    } finally {
      if (probe) probe.close();
    }
  }

  _readVerifiedFile(filePath, requireSchema = true) {
    if (!fs.existsSync(filePath)) return null;
    try {
      const buf = new Uint8Array(fs.readFileSync(filePath));
      if (this._verifyBytes(buf, requireSchema)) {
        return buf;
      }
      return null;
    } catch {
      return null;
    }
  }

  _recoverOrLoadInitialBytes() {
    const dbExists = fs.existsSync(this.dbPath);
    const tmpExists = fs.existsSync(this.tmpPath);
    const bakExists = fs.existsSync(this.bakPath);

    const validDb = dbExists ? this._readVerifiedFile(this.dbPath, true) : null;
    const validTmp = tmpExists ? this._readVerifiedFile(this.tmpPath, true) : null;
    const validBak = bakExists ? this._readVerifiedFile(this.bakPath, true) : null;

    if (validDb) {
      // Main DB is healthy; discard any leftover incomplete/corrupt .tmp file.
      if (tmpExists) {
        try { fs.unlinkSync(this.tmpPath); } catch {}
      }
      return validDb;
    }

    if (validTmp) {
      // Main DB missing/corrupt, but .tmp is verified valid: promote .tmp to main DB.
      fs.renameSync(this.tmpPath, this.dbPath);
      return validTmp;
    }

    if (tmpExists) {
      // .tmp is corrupt and main DB is missing/corrupt; never promote corrupt .tmp.
      try { fs.unlinkSync(this.tmpPath); } catch {}
    }

    if (validBak) {
      // Restore from previous valid backup.
      fs.copyFileSync(this.bakPath, this.dbPath);
      return validBak;
    }

    if (dbExists || bakExists) {
      this.consistencyError = new DatabaseConsistencyError(
        'Existing database and backup failed integrity verification.'
      );
      throw this.consistencyError;
    }

    return null;
  }

  /**
   * Executes a read-only query.
   */
  query(sql, params = []) {
    if (!this.db) throw new Error('Database not initialized');
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  /**
   * Serializes all mutations, persists atomically to disk, and rolls back
   * the in-memory database if disk persistence fails.
   *
   * @param {(db: import('sql.js').Database) => any} fn
   */
  mutate(fn) {
    const task = this._writeQueue.then(async () => {
      if (this.consistencyError) {
        throw this.consistencyError;
      }
      if (!this.db) {
        throw new Error('Database not initialized');
      }

      const snapshotBefore = this.lastPersistedBytes
        ? new Uint8Array(this.lastPersistedBytes)
        : new Uint8Array(this.db.export());

      let result;
      try {
        this.db.run('BEGIN IMMEDIATE;');
        result = await fn(this.db);
        this.db.run('COMMIT;');
      } catch (err) {
        try { this.db.run('ROLLBACK;'); } catch {}
        throw err;
      }

      try {
        await this._persistNow();
        return result;
      } catch (persistErr) {
        // Disk persistence failed: roll back in-memory DB to last persisted snapshot.
        try {
          if (this.db) this.db.close();
          this.db = new this.SQL.Database(snapshotBefore);
          this.db.run('PRAGMA foreign_keys = ON;');
          this.lastPersistedBytes = snapshotBefore;
        } catch (rollbackErr) {
          this.consistencyError = new DatabaseConsistencyError(
            `Persistence failed and rollback failed: ${rollbackErr.message}`
          );
          throw this.consistencyError;
        }
        throw persistErr;
      }
    });

    // Keep queue alive even after a rejected mutation
    this._writeQueue = task.catch(() => {});
    return task;
  }

  async _persistNow() {
    const bytes = new Uint8Array(this.db.export());

    if (this._persistHook) {
      await this._persistHook('before-write', { tmpPath: this.tmpPath, dbPath: this.dbPath });
    }

    // 1. Write temp file and fsync
    const fd = fs.openSync(this.tmpPath, 'w');
    try {
      fs.writeSync(fd, bytes, 0, bytes.length, 0);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    if (this._persistHook) {
      await this._persistHook('after-tmp-write', { tmpPath: this.tmpPath, dbPath: this.dbPath });
    }

    // 2. Verify temp file integrity before replacing monetra.db
    const verified = this._readVerifiedFile(this.tmpPath, true);
    if (!verified) {
      try { fs.unlinkSync(this.tmpPath); } catch {}
      throw new Error('Temporary database file failed integrity verification');
    }

    // 3. Preserve previous valid database as .bak before replacing
    if (fs.existsSync(this.dbPath)) {
      const prevValid = this._readVerifiedFile(this.dbPath, true);
      if (prevValid) {
        fs.copyFileSync(this.dbPath, this.bakPath);
      }
    }

    // 4. Atomic replacement on Windows
    fs.renameSync(this.tmpPath, this.dbPath);

    this.lastPersistedBytes = bytes;
  }

  /**
   * Exports a verified SQLite byte array (never includes uncommitted failed writes).
   */
  exportVerifiedBytes() {
    if (this.consistencyError) {
      throw this.consistencyError;
    }
    const bytes = new Uint8Array(this.db.export());
    if (!this._verifyBytes(bytes, true)) {
      throw new DatabaseConsistencyError('In-memory database failed integrity check');
    }
    return bytes;
  }

  /**
   * Creates a verified backup file at targetPath.
   */
  async createBackup(targetPath) {
    return this._writeQueue.then(() => {
      const bytes = this.exportVerifiedBytes();
      const tmpTarget = `${targetPath}.tmp`;
      const fd = fs.openSync(tmpTarget, 'w');
      try {
        fs.writeSync(fd, bytes, 0, bytes.length, 0);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      if (!this._readVerifiedFile(tmpTarget, true)) {
        try { fs.unlinkSync(tmpTarget); } catch {}
        throw new Error('Backup verification failed');
      }
      fs.renameSync(tmpTarget, targetPath);
      return { ok: true, path: targetPath, bytes: bytes.length };
    });
  }

  /**
   * Restores from already-verified SQLite bytes atomically, preserving the
   * previous valid database if persistence fails.
   */
  async restoreVerifiedBytes(candidateBytes) {
    return this._writeQueue.then(async () => {
      if (!this._verifyBytes(candidateBytes, true)) {
        throw new Error('Invalid or corrupt database bytes; existing database preserved');
      }

      const prevSnapshot = this.lastPersistedBytes
        ? new Uint8Array(this.lastPersistedBytes)
        : null;

      const nextDb = new this.SQL.Database(candidateBytes);
      nextDb.run('PRAGMA foreign_keys = ON;');
      this._ensureSchemaMigrationsOn(nextDb);
      nextDb.run(SCHEMA_SQL);

      const prevDb = this.db;
      this.db = nextDb;

      try {
        await this._persistNow();
        if (prevDb) prevDb.close();
        this.consistencyError = null;
        return { ok: true };
      } catch (err) {
        nextDb.close();
        this.db = prevDb;
        if (prevSnapshot) this.lastPersistedBytes = prevSnapshot;
        throw err;
      }
    });
  }

  _ensureSchemaMigrationsOn(targetDb) {
    const prev = this.db;
    this.db = targetDb;
    try {
      this._ensureSchemaMigrations();
    } finally {
      this.db = prev;
    }
  }

  /**
   * Restores from a backup file only after verifying its integrity and schema.
   * Preserves the existing valid database if the backup is invalid.
   */
  async restoreFromBackup(sourcePath) {
    const candidate = this._readVerifiedFile(sourcePath, true);
    if (!candidate) {
      throw new Error('Invalid or corrupt backup file; existing database preserved');
    }
    return this.restoreVerifiedBytes(candidate);
  }

  getIntegrityStatus() {
    const res = this.db.exec('PRAGMA integrity_check;');
    return res?.[0]?.values?.[0]?.[0] || 'unknown';
  }

  getSchemaVersion() {
    const res = this.db.exec('PRAGMA user_version;');
    return Number(res?.[0]?.values?.[0]?.[0] ?? 0);
  }

  close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}

module.exports = { DatabaseManager, DatabaseConsistencyError };
