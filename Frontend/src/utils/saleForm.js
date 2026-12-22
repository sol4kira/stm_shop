import { toCents } from "./money.js";
import {
  formatQuantityWithUnit,
  lineTotalCents,
  quantityToMilli,
} from "./units.js";

// Pure helpers for the sale form: validation, totals, stock check and payload
// all share the same unit-aware quantity conversion as the backend.

export function isSaleLineValid(item, unit) {
  const quantityMilli = quantityToMilli(item.quantity, unit);
  return (
    quantityMilli !== null &&
    quantityMilli > 0 &&
    toCents(item.salePrice) !== null
  );
}

export function saleLineCents(item, unit) {
  const priceCents = toCents(item.salePrice);
  const quantityMilli = quantityToMilli(item.quantity, unit);
  if (priceCents === null || quantityMilli === null || quantityMilli <= 0) {
    return 0;
  }
  return lineTotalCents(priceCents, quantityMilli) ?? 0;
}

export function saleTotalCents(items, unitFor) {
  return items.reduce(
    (sum, item) => sum + saleLineCents(item, unitFor(item.productId)),
    0
  );
}

// Returns true only when the requested quantity is valid and greater than the
// stock available in the product's own unit.
export function saleExceedsStock(item, product, unit) {
  if (!product) return false;
  const requestedMilli = quantityToMilli(item.quantity, unit);
  if (requestedMilli === null || requestedMilli <= 0) return false;
  const stockMilli = quantityToMilli(Number(product.productQuantity ?? 0), unit);
  if (stockMilli === null) return false;
  return requestedMilli > stockMilli;
}

// Returns stock left (in thousandths of the product's unit) after the entered
// quantity, clamped at zero, or null when quantity or stock is not valid.
export function remainingStockMilli(productQuantity, quantity, unit) {
  const stockValue =
    typeof productQuantity === "string" ? productQuantity.trim() : productQuantity;
  if (stockValue === null || stockValue === undefined || stockValue === "") {
    return null;
  }
  const stockMilli = quantityToMilli(Number(stockValue), unit);
  const quantityMilli = quantityToMilli(quantity, unit);
  if (stockMilli === null || quantityMilli === null || quantityMilli <= 0) {
    return null;
  }
  return Math.max(0, stockMilli - quantityMilli);
}

export function formatRemainingStock(productQuantity, quantity, unit) {
  const remainingMilli = remainingStockMilli(productQuantity, quantity, unit);
  if (remainingMilli === null) return "—";
  return formatQuantityWithUnit(remainingMilli / 1000, unit);
}

export function isCreditBlockedByDebt({
  outstandingDebt,
  maxCustomerDebt,
  creditCents,
}) {
  return (
    Number(creditCents) > 0 &&
    Number(outstandingDebt) > Number(maxCustomerDebt)
  );
}

export function salePayloadItems(items, unitFor) {
  return items.map((item) => ({
    productId: item.productId,
    quantity: quantityToMilli(item.quantity, unitFor(item.productId)) / 1000,
    salePrice: item.salePrice,
  }));
}
