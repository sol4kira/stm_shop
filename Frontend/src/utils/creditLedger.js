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
