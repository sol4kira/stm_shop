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
