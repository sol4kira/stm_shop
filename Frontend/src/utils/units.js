import { formatQuantity } from "./money.js";

// Mirrors Backend/Src/Utils/units.js: each product has one fixed unit.
// Carton and piece are countable (whole numbers); meter accepts up to three
// decimals. Validation rejects bad values instead of rounding them.
export const UNIT_CODES = Object.freeze(["ctn", "pec", "mt"]);

export const UNIT_NAMES = Object.freeze({
  ctn: "carton",
  pec: "piece",
  mt: "meter",
});

export const DEFAULT_UNIT = "pec";

export const UNIT_OPTIONS = Object.freeze([
  { code: "ctn", label: "Carton (ctn)" },
  { code: "pec", label: "Piece (pec)" },
  { code: "mt", label: "Meter (mt)" },
]);

const MAX_QUANTITY_MILLI = 999_999_999_999;
const METER_QUANTITY_STRING = /^\d+(?:\.\d{1,3})?$/;
const WHOLE_QUANTITY_STRING = /^\d+$/;

export function isUnit(value) {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(UNIT_NAMES, value)
  );
}

export function unitName(value) {
  return isUnit(value) ? UNIT_NAMES[value] : "";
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
  if (!isUnit(unit)) return false;

  let milli;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (unit === "mt") {
      if (!METER_QUANTITY_STRING.test(trimmed)) return false;
      const [whole, fraction = ""] = trimmed.split(".");
      milli = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
    } else {
      if (!WHOLE_QUANTITY_STRING.test(trimmed)) return false;
      milli = Number(trimmed) * 1000;
    }
  } else if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return false;
    if (unit === "mt") {
      const exact = value * 1000;
      milli = Math.round(exact);
      if (Math.abs(exact - milli) > 1e-6) return false;
    } else {
      if (!Number.isInteger(value)) return false;
      milli = value * 1000;
    }
  } else {
    return false;
  }

  return Number.isSafeInteger(milli) && milli >= 0 && milli <= MAX_QUANTITY_MILLI;
}

export function formatQuantityWithUnit(value, unit) {
  const quantity = formatQuantity(value);
  return isUnit(unit) ? `${quantity} ${unit}` : quantity;
}

export function describeQuantityWithUnit(value, unit) {
  const quantity = formatQuantity(value);
  return isUnit(unit) ? `${quantity} ${unitName(unit)}` : quantity;
}
