// Shared currency/quantity formatting so the same number never renders
// two different ways on two different pages.

const moneyFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const quantityFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 3,
});

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

// "Not loaded" and "zero" are different facts, so unknown renders as a dash.
export function formatMoney(value) {
  const amount = toFiniteNumber(value);
  if (amount === null) return "—";
  return `${moneyFormatter.format(amount)} ETB`;
}

export function formatQuantity(value) {
  const quantity = toFiniteNumber(value);
  if (quantity === null) return "—";
  return quantityFormatter.format(quantity);
}

// Money math runs in integer cents so totals never drift. Mirrors the backend
// helper: a value with more than two decimals is rejected rather than rounded.
const MONEY_STRING = /^\d+(\.\d{1,2})?$/;

export const MAX_AMOUNT_CENTS = 9_999_999_999;

export function toCents(value) {
  if (value === null || value === undefined) return null;

  let cents;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!MONEY_STRING.test(trimmed)) return null;
    const [whole, fraction = ""] = trimmed.split(".");
    cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  } else if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    const exact = value * 100;
    cents = Math.round(exact);
    if (Math.abs(exact - cents) > 1e-6) return null;
  } else {
    return null;
  }

  return Number.isSafeInteger(cents) ? cents : null;
}

export function centsToNumber(cents) {
  return cents / 100;
}

export function sumCents(values) {
  return values.reduce((total, cents) => total + cents, 0);
}
