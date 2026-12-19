// Unit-aware quantity rules. A product has exactly one fixed unit:
//   ctn = carton, pec = piece, mt = meter
//
// Carton and piece are countable, so their quantities must be whole numbers.
// Meter is measured, so it accepts up to three decimals. Quantities are parsed
// into integer thousandths so arithmetic never drifts through floating point.
//
// The DECIMAL(12,3) columns can hold at most 999,999,999.999.

const { MAX_AMOUNT_CENTS } = require('./money.js');

const UNIT_CODES = Object.freeze(['ctn', 'pec', 'mt']);

const UNIT_NAMES = Object.freeze({
  ctn: 'carton',
  pec: 'piece',
  mt: 'meter',
});

const MAX_QUANTITY_MILLI = 999_999_999_999;

const METER_QUANTITY_STRING = /^\d+(?:\.\d{1,3})?$/;
const WHOLE_QUANTITY_STRING = /^\d+$/;

function isUnit(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(UNIT_NAMES, value);
}

// Converts a form/JSON quantity to integer thousandths. Returns null when the
// unit is unknown, the value is missing/malformed, the value has more decimals
// than the unit allows, or it does not fit DECIMAL(12,3).
//
// Line quantities are positive by default. Pass { allowZero: true } for stock
// quantities such as productQuantity.
function toQuantityMilli(value, unit, options = {}) {
  if (!isUnit(unit)) return null;
  const allowZero = options.allowZero === true;

  let milli;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (unit === 'mt') {
      if (!METER_QUANTITY_STRING.test(trimmed)) return null;
      const [whole, fraction = ''] = trimmed.split('.');
      milli = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
    } else {
      if (!WHOLE_QUANTITY_STRING.test(trimmed)) return null;
      milli = Number(trimmed) * 1000;
    }
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    if (unit === 'mt') {
      const exact = value * 1000;
      milli = Math.round(exact);
      // More than three decimals is ambiguous, so reject instead of rounding.
      if (Math.abs(exact - milli) > 1e-6) return null;
    } else {
      if (!Number.isInteger(value)) return null;
      milli = value * 1000;
    }
  } else {
    return null;
  }

  if (!Number.isSafeInteger(milli) || milli < 0 || milli > MAX_QUANTITY_MILLI) return null;
  if (!allowZero && milli === 0) return null;
  return milli;
}

// Database-ready decimal string: 2500 -> '2.5', 2123 -> '2.123'.
function quantityMilliToAmount(milli) {
  const whole = Math.trunc(milli / 1000);
  const fraction = milli % 1000;
  if (fraction === 0) return String(whole);
  return `${whole}.${String(fraction).padStart(3, '0').replace(/0+$/, '')}`;
}

// JSON/display number: 2500 -> 2.5.
function quantityMilliToNumber(milli) {
  return milli / 1000;
}

// Line total in whole cents. priceCents * quantityMilli is exact in BigInt,
// then rounded half-up once per line. Returns null when either input is invalid
// or the rounded total exceeds the DECIMAL(10,2) money ceiling.
function lineTotalCents(priceCents, quantityMilli) {
  if (!Number.isSafeInteger(priceCents) || priceCents < 0 || priceCents > MAX_AMOUNT_CENTS) {
    return null;
  }
  if (
    !Number.isSafeInteger(quantityMilli) ||
    quantityMilli <= 0 ||
    quantityMilli > MAX_QUANTITY_MILLI
  ) {
    return null;
  }

  const total = (BigInt(priceCents) * BigInt(quantityMilli) + 500n) / 1000n;
  if (total > BigInt(MAX_AMOUNT_CENTS)) return null;
  return Number(total);
}

module.exports = {
  UNIT_CODES,
  UNIT_NAMES,
  MAX_QUANTITY_MILLI,
  isUnit,
  toQuantityMilli,
  quantityMilliToAmount,
  quantityMilliToNumber,
  lineTotalCents,
};
