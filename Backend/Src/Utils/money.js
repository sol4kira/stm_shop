// Money is stored and summed in integer cents, never in floats. Floating point
// addition of decimal amounts drifts (0.1 + 0.2 !== 0.3), and a shop's books
// cannot afford that drift.
//
// The database columns are DECIMAL(10,2), so the largest representable amount is
// 99,999,999.99. Anything larger is rejected here before it reaches MySQL.

const MAX_AMOUNT_CENTS = 9_999_999_999;

const MONEY_STRING = /^\d+(\.\d{1,2})?$/;

// Converts a form/JSON amount to integer cents. Returns null when the value is
// missing, malformed, negative, sub-cent, or too large to store.
function toCents(value) {
  if (value === null || value === undefined) return null;

  let cents;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!MONEY_STRING.test(trimmed)) return null;
    const [whole, fraction = ''] = trimmed.split('.');
    cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    const exact = value * 100;
    cents = Math.round(exact);
    // A value with more than two decimals is ambiguous, so reject it instead of
    // quietly rounding money.
    if (Math.abs(exact - cents) > 1e-6) return null;
  } else {
    return null;
  }

  if (!Number.isSafeInteger(cents) || cents > MAX_AMOUNT_CENTS) return null;
  return cents;
}

// Database-ready decimal string: 3050 -> '30.50'.
function centsToAmount(cents) {
  return (cents / 100).toFixed(2);
}

// JSON/display number: 3050 -> 30.5.
function centsToNumber(cents) {
  return cents / 100;
}

// Sums an array of integer cent values.
function sumCents(values) {
  let total = 0;
  for (const cents of values) {
    total += cents;
  }
  return total;
}

module.exports = {
  MAX_AMOUNT_CENTS,
  toCents,
  centsToAmount,
  centsToNumber,
  sumCents,
};
