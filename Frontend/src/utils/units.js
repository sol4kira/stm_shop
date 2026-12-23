import { formatMoney, formatQuantity, MAX_AMOUNT_CENTS, toCents } from "./money.js";

// Mirrors Backend/Src/Utils/units.js: each product has one fixed unit.
// Carton and pcs are countable (whole numbers); meter accepts up to three
// decimals. Validation rejects bad values instead of rounding them.
export const UNIT_CODES = Object.freeze(["ctn", "pec", "mt"]);

export const UNIT_NAMES = Object.freeze({
  ctn: "carton",
  pec: "pcs",
  mt: "meter",
});

// Display abbreviations keep the storage code "pec" while users see "pcs".
export const UNIT_ABBREVIATIONS = Object.freeze({
  ctn: "ctn",
  pec: "pcs",
  mt: "mt",
});

// Singular names used for hover/accessibility descriptions.
export const UNIT_DESCRIPTIONS = Object.freeze({
  ctn: "carton",
  pec: "piece",
  mt: "meter",
});

export const DEFAULT_UNIT = "pec";

export const UNIT_OPTIONS = Object.freeze([
  { code: "ctn", label: "ctn", title: "carton" },
  { code: "pec", label: "pcs", title: "piece" },
  { code: "mt", label: "mt", title: "meter" },
]);

const MAX_QUANTITY_MILLI = 999_999_999_999;
const METER_QUANTITY_STRING = /^\d+(?:\.\d{1,3})?$/;
const WHOLE_QUANTITY_STRING = /^\d+$/;
// Saved API/DB decimals may serialize whole quantities as "2.000".
const TRAILING_DECIMAL_ZEROS = /\.0+$/;

export function isUnit(value) {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(UNIT_NAMES, value)
  );
}

export function unitName(value) {
  return isUnit(value) ? UNIT_NAMES[value] : "";
}

export function unitAbbreviation(value) {
  return isUnit(value) ? UNIT_ABBREVIATIONS[value] : "";
}

export function unitDescription(value) {
  return isUnit(value) ? UNIT_DESCRIPTIONS[value] : "";
}

export function quantityStep(unit) {
  return unit === "mt" ? "0.001" : "1";
}

export function quantityValidationMessage(unit) {
  if (unit === "mt") {
    return "Meter quantity must be 0 or more, with up to 3 decimals.";
  }
  if (unit === "ctn" || unit === "pec") {
    return `${unitName(unit)} quantity must be a whole number, 0 or more.`;
  }
  return "Choose a valid unit.";
}

export function isValidQuantityForUnit(value, unit) {
  return quantityToMilli(value, unit) !== null;
}

// Converts a form value to integer thousandths for its unit, mirroring the
// backend parser. Returns null for anything the API would reject.
export function quantityToMilli(value, unit) {
  if (!isUnit(unit)) return null;

  let milli;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (unit === "mt") {
      if (!METER_QUANTITY_STRING.test(trimmed)) return null;
      const [whole, fraction = ""] = trimmed.split(".");
      milli = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
    } else {
      if (!WHOLE_QUANTITY_STRING.test(trimmed)) return null;
      milli = Number(trimmed) * 1000;
    }
  } else if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    if (unit === "mt") {
      const exact = value * 1000;
      milli = Math.round(exact);
      if (Math.abs(exact - milli) > 1e-6) return null;
    } else {
      if (!Number.isInteger(value)) return null;
      milli = value * 1000;
    }
  } else {
    return null;
  }

  return Number.isSafeInteger(milli) && milli >= 0 && milli <= MAX_QUANTITY_MILLI
    ? milli
    : null;
}

// Display helpers read saved quantities from the API, where carton/piece
// values arrive as "2.000". Form validation stays strict via quantityToMilli.
function storedQuantityToMilli(value, unit) {
  if (typeof value === "string") {
    const trimmed = value.trim().replace(TRAILING_DECIMAL_ZEROS, "");
    return quantityToMilli(trimmed, unit);
  }
  return quantityToMilli(value, unit);
}

// Same half-up, per-line rounding as the backend so the displayed total and
// the saved total agree to the cent.
export function lineTotalCents(priceCents, quantityMilli) {
  if (
    !Number.isSafeInteger(priceCents) ||
    priceCents < 0 ||
    priceCents > MAX_AMOUNT_CENTS
  ) {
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

export function formatQuantityWithUnit(value, unit) {
  const quantity = formatQuantity(value);
  return isUnit(unit) ? `${quantity} ${UNIT_ABBREVIATIONS[unit]}` : quantity;
}

export function describeQuantityWithUnit(value, unit) {
  const quantity = formatQuantity(value);
  return isUnit(unit) ? `${quantity} ${unitName(unit)}` : quantity;
}

// Detail views summarize stock per unit in integer thousandths, because
// cartons, pieces, and meters cannot be added into one meaningful number.
export function summarizeQuantitiesByUnit(lines) {
  const totals = new Map();
  for (const line of lines || []) {
    const unit = line?.unit;
    if (!isUnit(unit)) continue;
    const milli = storedQuantityToMilli(line.quantity, unit);
    if (milli === null) continue;
    totals.set(unit, (totals.get(unit) || 0) + milli);
  }
  return UNIT_CODES.filter((unit) => totals.has(unit)).map((unit) => ({
    unit,
    quantity: totals.get(unit) / 1000,
  }));
}

export function formatQuantitiesByUnit(lines) {
  const summary = summarizeQuantitiesByUnit(lines);
  if (summary.length === 0) return "—";
  return summary
    .map(({ quantity, unit }) => formatQuantityWithUnit(quantity, unit))
    .join(", ");
}

// Detail lines show the same half-up, per-line rounded total the backend saves.
export function formatLineSubtotal(price, quantity, unit) {
  const priceCents = toCents(price);
  const quantityMilli = storedQuantityToMilli(quantity, unit);
  if (priceCents === null || quantityMilli === null) return "—";
  const cents =
    quantityMilli === 0 ? 0 : lineTotalCents(priceCents, quantityMilli);
  return cents === null ? "—" : formatMoney(cents / 100);
}
