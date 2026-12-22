import { formatDisplayDate } from "./dates.js";

// Pure helpers shared by the credit ledger component: amount fallbacks,
// payment-date formatting, and row sorting without due-date concepts.

export function readCreditAmounts(config, item) {
  const remaining = Number(item?.[config.creditAmountKey] ?? 0) || 0;
  const originalValue = item?.[config.originalKey];
  const paidValue = item?.[config.paidKey];
  const initialAmount =
    originalValue === undefined || originalValue === null
      ? remaining
      : Number(originalValue) || 0;
  const paid =
    paidValue === undefined || paidValue === null
      ? Math.max(initialAmount - remaining, 0)
      : Number(paidValue) || 0;
  return { initialAmount, paid, remaining };
}

export function collectPaymentDates(detail, paymentDateKey = "paymentDate") {
  const direct = Array.isArray(detail?.payment)
    ? detail.payment.map((row) => row?.[paymentDateKey])
    : [];
  const credit = Array.isArray(detail?.creditPayments)
    ? detail.creditPayments.map((row) => row?.paymentDate)
    : [];
  return [...new Set([...direct, ...credit].filter(Boolean))];
}

export function formatPaymentDates(dates = []) {
  const unique = [...new Set((dates || []).filter(Boolean))];
  if (unique.length === 0) return "—";
  return unique.map((value) => formatDisplayDate(value)).join(", ");
}

// Sums each party's remaining open credit across all rows. Only positive
// amounts count; rounding to cents in the accumulator keeps sums like
// 0.1 + 0.2 equal to 0.3.
export function buildOutstandingByParty(credits, partyIdKey, creditAmountKey) {
  const totals = new Map();
  for (const item of credits || []) {
    const rawId = item?.[partyIdKey];
    if (rawId === null || rawId === undefined || rawId === "") continue;
    const amount = Number(item?.[creditAmountKey] ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const key = String(rawId);
    totals.set(key, Math.round(((totals.get(key) || 0) + amount) * 100) / 100);
  }
  return totals;
}

export function filterCreditsByParty(credits, partyIdKey, partyId) {
  if (partyId === null || partyId === undefined || String(partyId) === "") {
    return credits || [];
  }
  const target = String(partyId);
  return (credits || []).filter(
    (item) =>
      item?.[partyIdKey] !== null &&
      item?.[partyIdKey] !== undefined &&
      String(item[partyIdKey]) === target
  );
}

export function sortCreditRows(rows, sortBy) {
  return [...rows].sort((a, b) => {
    if (sortBy === "name") {
      return String(a.partyName || "").localeCompare(String(b.partyName || ""));
    }
    const aDate = a.paymentDate || "";
    const bDate = b.paymentDate || "";
    if (aDate && bDate) {
      const byDate = String(bDate).localeCompare(String(aDate));
      if (byDate !== 0) return byDate;
    } else if (aDate) {
      return -1;
    } else if (bDate) {
      return 1;
    }
    return Number(b.recordId || 0) - Number(a.recordId || 0);
  });
}
