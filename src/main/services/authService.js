'use strict';

const crypto = require('crypto');

const PIN_KEY = 'pin_config';
const PIN_RE = /^\d{4,12}$/;

class AuthService {
  constructor(dbManager) {
    this.dbManager = dbManager;
    this._failedAttempts = 0;
    this._lockedUntilMs = 0;
    this._isLocked = this.hasPin();
  }

  _getConfig() {
    const row = this.dbManager.query('SELECT value_json FROM app_settings WHERE key = ?', [PIN_KEY])[0];
    if (!row) return null;
    try {
      return JSON.parse(row.value_json);
    } catch {
      return null;
    }
  }

  hasPin() {
    const cfg = this._getConfig();
    return Boolean(cfg && cfg.salt && cfg.hash);
  }

  isLocked() {
    if (!this.hasPin()) return false;
    return this._isLocked;
  }

  getStatus() {
    const cfg = this._getConfig();
    return {
      hasPin: Boolean(cfg && cfg.hash),
      isLocked: this.isLocked(),
      autoLockMinutes: cfg?.autoLockMinutes || 0,
      failedAttempts: this._failedAttempts,
      cooldownRemainingMs: Math.max(0, this._lockedUntilMs - Date.now()),
    };
  }

  _hashPin(pin, salt) {
    return crypto.scryptSync(pin, salt, 64).toString('hex');
  }

  _verifyAgainstConfig(pin, cfg) {
    const candidate = Buffer.from(this._hashPin(pin, cfg.salt), 'hex');
    const expected = Buffer.from(cfg.hash, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  }

  _checkRateLimit() {
    const now = Date.now();
    if (this._lockedUntilMs > now) {
      const secs = Math.ceil((this._lockedUntilMs - now) / 1000);
      throw new Error(`Too many failed PIN attempts. Try again in ${secs}s.`);
    }
  }

  _recordFailure() {
    this._failedAttempts += 1;
    if (this._failedAttempts >= 3) {
      const delayMs = Math.min(60000, Math.pow(2, this._failedAttempts - 3) * 2000);
      this._lockedUntilMs = Date.now() + delayMs;
    }
  }

  verifyPin(pin) {
    if (typeof pin !== 'string' || !PIN_RE.test(pin)) {
      throw new Error('PIN must be 4 to 12 digits');
    }
    const cfg = this._getConfig();
    if (!cfg) {
      this._isLocked = false;
      return { unlocked: true };
    }

    this._checkRateLimit();
    if (!this._verifyAgainstConfig(pin, cfg)) {
      this._recordFailure();
      const rem = Math.max(0, Math.ceil((this._lockedUntilMs - Date.now()) / 1000));
      throw new Error(rem > 0 ? `Incorrect PIN. Locked for ${rem}s.` : 'Incorrect PIN.');
    }

    this._failedAttempts = 0;
    this._lockedUntilMs = 0;
    this._isLocked = false;
    return { unlocked: true };
  }

  async setPin({ newPin, currentPin = null, autoLockMinutes = 0 }) {
    if (typeof newPin !== 'string' || !PIN_RE.test(newPin)) {
      throw new Error('New PIN must be 4 to 12 digits');
    }
    const existing = this._getConfig();
    if (existing) {
      if (typeof currentPin !== 'string' || !PIN_RE.test(currentPin)) {
        throw new Error('Current PIN is required to change PIN');
      }
      this._checkRateLimit();
      if (!this._verifyAgainstConfig(currentPin, existing)) {
        this._recordFailure();
        throw new Error('Current PIN is incorrect');
      }
      this._failedAttempts = 0;
      this._lockedUntilMs = 0;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = this._hashPin(newPin, salt);
    const mins = Number.isInteger(autoLockMinutes) && autoLockMinutes >= 0 && autoLockMinutes <= 120
      ? autoLockMinutes
      : (existing?.autoLockMinutes || 0);

    await this.dbManager.mutate((db) => {
      db.run(
        `INSERT INTO app_settings (key, value_json) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
        [PIN_KEY, JSON.stringify({ salt, hash, autoLockMinutes: mins })]
      );
    });

    this._isLocked = false;
    return this.getStatus();
  }

  async setAutoLockMinutes(minutes) {
    const cfg = this._getConfig();
    if (!cfg) throw new Error('Set a PIN before configuring auto-lock');
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 120) {
      throw new Error('Auto-lock minutes must be between 0 and 120');
    }
    await this.dbManager.mutate((db) => {
      db.run(
        `INSERT INTO app_settings (key, value_json) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
        [PIN_KEY, JSON.stringify({ ...cfg, autoLockMinutes: minutes })]
      );
    });
    return this.getStatus();
  }

  async removePin(currentPin) {
    const existing = this._getConfig();
    if (!existing) return this.getStatus();
    if (typeof currentPin !== 'string' || !PIN_RE.test(currentPin)) {
      throw new Error('Current PIN is required to remove PIN lock');
    }
    this._checkRateLimit();
    if (!this._verifyAgainstConfig(currentPin, existing)) {
      this._recordFailure();
      throw new Error('Current PIN is incorrect');
    }

    await this.dbManager.mutate((db) => {
      db.run('DELETE FROM app_settings WHERE key = ?', [PIN_KEY]);
    });

    this._failedAttempts = 0;
    this._lockedUntilMs = 0;
    this._isLocked = false;
    return this.getStatus();
  }

  lock() {
    if (!this.hasPin()) {
      throw new Error('No PIN configured');
    }
    this._isLocked = true;
    return this.getStatus();
  }
}

module.exports = { AuthService };
