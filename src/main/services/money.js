'use strict';

class MoneyValidationError extends Error {
  constructor(message, code = 'INVALID_MONEY') {
    super(message);
    this.name = 'MoneyValidationError';
    this.code = code;
  }
}

const DECIMAL_RE = /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))$/;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Exact decimal-to-paise parser.
 * Accepts positive, zero, and negative values with at most 2 decimal places.
 * Never silently rounds invalid input and enforces Number.isSafeInteger bounds.
 *
 * @param {string|number} input
 * @returns {number} Integer paise
 */
function parseDecimalToPaise(input) {
  if (typeof input !== 'string' && typeof input !== 'number') {
    throw new MoneyValidationError('Amount must be a number or numeric string');
  }

  if (typeof input === 'number' && !Number.isFinite(input)) {
    throw new MoneyValidationError('Amount must be a finite number');
  }

  const raw = String(input).trim();
  if (!raw) {
    throw new MoneyValidationError('Amount is required');
  }

  const match = DECIMAL_RE.exec(raw);
  if (!match) {
    throw new MoneyValidationError('Amount must be a valid decimal number');
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const intPart = match[2] || '0';
  const fracPart = match[3] !== undefined ? match[3] : (match[4] || '');

  if (fracPart.length > 2) {
    throw new MoneyValidationError('Amount cannot have more than 2 decimal places', 'TOO_MANY_DECIMALS');
  }

  const fracPadded = fracPart.padEnd(2, '0');
  const magnitude = BigInt(intPart) * 100n + BigInt(fracPadded);

  if (magnitude > MAX_SAFE) {
    throw new MoneyValidationError('Amount exceeds safe integer range', 'UNSAFE_INTEGER');
  }

  const signed = magnitude === 0n ? 0n : sign * magnitude;
  return Number(signed);
}

/**
 * Transaction amounts (income, expense, transfer) must be strictly positive (> 0).
 */
function parseTransactionAmount(input) {
  const paise = parseDecimalToPaise(input);
  if (paise <= 0) {
    throw new MoneyValidationError('Transaction amount must be greater than zero', 'NON_POSITIVE');
  }
  return paise;
}

/**
 * Account opening balances may be zero or positive (>= 0).
 */
function parseOpeningBalance(input) {
  const paise = parseDecimalToPaise(input);
  if (paise < 0) {
    throw new MoneyValidationError('Opening balance cannot be negative', 'NEGATIVE_BALANCE');
  }
  return paise;
}

/**
 * Goal allocations must be strictly positive (> 0).
 */
function parseGoalAllocation(input) {
  const paise = parseDecimalToPaise(input);
  if (paise <= 0) {
    throw new MoneyValidationError('Goal allocation must be greater than zero', 'NON_POSITIVE');
  }
  return paise;
}

/**
 * Goal releases must be strictly negative (< 0).
 */
function parseGoalRelease(input) {
  const paise = parseDecimalToPaise(input);
  if (paise >= 0) {
    throw new MoneyValidationError('Goal release must be a negative amount', 'NON_NEGATIVE');
  }
  return paise;
}

module.exports = {
  MoneyValidationError,
  parseDecimalToPaise,
  parseTransactionAmount,
  parseOpeningBalance,
  parseGoalAllocation,
  parseGoalRelease,
};
