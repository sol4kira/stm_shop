import { MAX_AMOUNT_CENTS, centsToNumber, toCents } from "./money.js";

// Validates the owner-entered outstanding-debt limit with the same rules the
// backend uses, so the form and API agree on what is acceptable.
export function parseDebtLimit(raw) {
  const cents = toCents(raw);
  if (cents === null || cents > MAX_AMOUNT_CENTS) return null;
  return centsToNumber(cents);
}

export function formatDebtLimitForInput(value) {
  if (value === null || value === undefined || value === "") return "";
  const amount = Number(value);
  return Number.isFinite(amount) ? String(amount) : "";
}
