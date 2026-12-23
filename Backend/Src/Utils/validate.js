// Small, dependency-free validators for request payloads. Each returns a
// primitive or null so controllers can produce one generic 400 instead of
// leaking which internal check failed.

// Accepts 0 (the walk-in customer) and positive integers. Rejects floats,
// negatives, and non-numeric strings.
function toIntegerId(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  return Number.isInteger(num) && num >= 0 ? num : null;
}

function isPositiveInteger(value) {
  const num = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  return Number.isInteger(num) && num > 0;
}

// A calendar date in the exact shape the `date` column expects. Rejects
// impossible days such as 2026-02-31.
function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

const PAYMENT_TYPES = ['cash', 'mobile_banking', 'credit'];

function isPaymentType(value) {
  return PAYMENT_TYPES.includes(value);
}

// Trims and checks a human-name field. Returns the trimmed string or null.
function normalizeText(value, maxLength) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  return trimmed;
}

// Idempotency keys are stored in varchar(64); reject missing or oversized keys
// before they reach the database.
function normalizeRequestId(value) {
  return normalizeText(value, 64);
}

// Accepts Ethiopian local (09xxxxxxxx / 07xxxxxxxx) and +251 / 251 forms,
// ignoring spaces and dashes, and always stores the local 10-digit shape.
// Returns null for anything that is not a valid phone number.
function normalizePhone(value) {
  if (typeof value !== 'string') return null;
  const compact = value.replace(/[\s-]/g, '');
  let local = compact;
  if (/^\+251\d{9}$/.test(compact)) {
    local = `0${compact.slice(4)}`;
  } else if (/^251\d{9}$/.test(compact)) {
    local = `0${compact.slice(3)}`;
  }
  return /^0\d{9}$/.test(local) ? local : null;
}

// Non-negative safe integer (accepts numeric strings). Used for stock counts.
function toNonNegativeInteger(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const num = Number(value.trim());
    return Number.isSafeInteger(num) ? num : null;
  }
  return null;
}

module.exports = {
  PAYMENT_TYPES,
  toIntegerId,
  isPositiveInteger,
  isIsoDate,
  isPaymentType,
  normalizeText,
  normalizeRequestId,
  normalizePhone,
  toNonNegativeInteger,
};
