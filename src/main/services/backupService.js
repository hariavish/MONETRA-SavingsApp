'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { SCHEMA_VERSION } = require('../db/schema');

const MAX_BACKUP_BYTES = 100 * 1024 * 1024; // 100 MB hard limit
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

class BackupService {
  constructor(dbManager, backupsDir, appVersion = '2.0.0') {
    this.dbManager = dbManager;
    this.backupsDir = backupsDir;
    this.appVersion = appVersion;
  }

  /**
   * Ensures any pending writes are flushed, builds a verified backup envelope,
   * writes atomically via .tmp + fsync, validates the written file, and renames.
   */
  async createBackup(targetPath = null) {
    fs.mkdirSync(this.backupsDir, { recursive: true });

    const finalPath = targetPath
      ? path.resolve(targetPath)
      : path.join(this.backupsDir, this._generateDefaultFilename('monetra-backup'));

    if (fs.existsSync(finalPath)) {
      throw new Error(`Backup file already exists and will not be overwritten: ${finalPath}`);
    }

    // Wait for any in-flight write queue and ensure DB is persisted before backup
    const bytes = await this.dbManager._writeQueue.then(() => this.dbManager.exportVerifiedBytes());
    const buf = Buffer.from(bytes);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

    const envelope = {
      format: 'monetra-backup',
      appVersion: this.appVersion,
      schemaVersion: this.dbManager.getSchemaVersion() || SCHEMA_VERSION,
      createdAt: Date.now(),
      integrity: 'ok',
      sha256,
      byteLength: buf.length,
      dbBase64: buf.toString('base64'),
    };

    const jsonStr = JSON.stringify(envelope, null, 2);
    const tmpPath = `${finalPath}.tmp`;

    fs.mkdirSync(path.dirname(finalPath), { recursive: true });
    try {
      const fd = fs.openSync(tmpPath, 'w');
      try {
        fs.writeSync(fd, jsonStr, 0, 'utf8');
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }

      // Independently validate the written temporary backup before promoting
      const check = this.validateBackupFile(tmpPath);
      if (!check.valid) {
        throw new Error('Written backup failed independent validation');
      }

      fs.renameSync(tmpPath, finalPath);
      return {
        ok: true,
        path: finalPath,
        metadata: check.metadata,
      };
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
      throw err;
    }
  }

  _generateDefaultFilename(prefix) {
    const d = new Date();
    const stamp = d.toISOString().replace(/[:.]/g, '-');
    const rand = crypto.randomBytes(2).toString('hex');
    return `${prefix}-${stamp}-${rand}.monetra-backup.json`;
  }

  validateBackupFile(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error('Backup file does not exist');
    }

    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      throw new Error('Backup path is not a regular file');
    }
    if (stat.size > MAX_BACKUP_BYTES) {
      throw new Error(`Backup file exceeds maximum allowed size (${MAX_BACKUP_BYTES} bytes)`);
    }

    let raw;
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      throw new Error(`Could not read backup file: ${err.message}`);
    }
    if (Buffer.byteLength(raw, 'utf8') > MAX_BACKUP_BYTES) {
      throw new Error(`Backup file exceeds maximum allowed size (${MAX_BACKUP_BYTES} bytes)`);
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('Backup file is not valid JSON');
    }

    if (!parsed || parsed.format !== 'monetra-backup' || typeof parsed.dbBase64 !== 'string') {
      throw new Error('Unsupported or malformed Monetra backup format');
    }

    if (
      parsed.dbBase64.length === 0 ||
      parsed.dbBase64.length % 4 !== 0 ||
      !BASE64_RE.test(parsed.dbBase64)
    ) {
      throw new Error('Malformed Base64 payload in backup file');
    }

    const schemaVersion = Number(parsed.schemaVersion);
    if (!Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > SCHEMA_VERSION) {
      throw new Error(
        `Incompatible backup schema version (${parsed.schemaVersion}); supported: 1..${SCHEMA_VERSION}`
      );
    }

    const dbBuf = Buffer.from(parsed.dbBase64, 'base64');
    if (dbBuf.toString('base64') !== parsed.dbBase64) {
      throw new Error('Non-canonical Base64 encoding in backup file');
    }
    if (parsed.byteLength !== undefined && dbBuf.length !== parsed.byteLength) {
      throw new Error('Backup byte length mismatch (incomplete or truncated backup)');
    }

    const actualSha = crypto.createHash('sha256').update(dbBuf).digest('hex');
    if (parsed.sha256 !== actualSha) {
      throw new Error('Backup checksum mismatch (corrupted backup)');
    }

    const dbBytes = new Uint8Array(dbBuf);
    if (!this.dbManager._verifyBytes(dbBytes, true)) {
      throw new Error('Backup SQLite integrity or schema check failed');
    }

    return {
      valid: true,
      metadata: {
        appVersion: String(parsed.appVersion || 'unknown'),
        schemaVersion,
        createdAt: Number(parsed.createdAt) || null,
        integrity: 'ok',
        sha256: actualSha,
        byteLength: dbBuf.length,
      },
      dbBytes,
    };
  }

  async restoreFromBackup(sourcePath) {
    // 1. Validate backup completely before touching live DB
    const validated = this.validateBackupFile(sourcePath);

    // 2. Create a recovery backup of the current database before replacing
    const recoveryPath = path.join(
      this.backupsDir,
      this._generateDefaultFilename('pre-restore-recovery')
    );
    const recovery = await this.createBackup(recoveryPath);

    // 3. Atomically replace live DB (rolls back automatically if persistence fails)
    await this.dbManager.restoreVerifiedBytes(validated.dbBytes);

    return {
      ok: true,
      restoredFrom: sourcePath,
      recoveryBackupPath: recovery.path,
      metadata: validated.metadata,
      integrity: this.dbManager.getIntegrityStatus(),
    };
  }
}

module.exports = { BackupService };
