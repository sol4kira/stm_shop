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

module.exports = {
  PAYMENT_TYPES,
  toIntegerId,
  isPositiveInteger,
  isIsoDate,
  isPaymentType,
};
