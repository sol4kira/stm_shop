import { toCents } from "./money.js";
import { lineTotalCents, quantityToMilli } from "./units.js";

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

export function salePayloadItems(items, unitFor) {
  return items.map((item) => ({
    productId: item.productId,
    quantity: quantityToMilli(item.quantity, unitFor(item.productId)) / 1000,
    salePrice: item.salePrice,
  }));
}
