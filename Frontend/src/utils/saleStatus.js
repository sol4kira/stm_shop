// Derives a sale's payment status from the paid amount recorded at sale time
// and any remaining credit. Credit sales that were later settled count as Paid.
export function getSalePaymentStatus(row) {
  const total = Number(row?.saleTotalAmount ?? 0);
  const hasPaid = row?.salePaidAmount !== undefined && row?.salePaidAmount !== null;
  const paid = hasPaid ? Number(row.salePaidAmount) : null;
  const hasRemaining =
    row?.saleCreditRemaining !== undefined && row?.saleCreditRemaining !== null;
  const creditRemaining = hasRemaining ? Number(row.saleCreditRemaining) : 0;

  if (Number.isFinite(creditRemaining) && creditRemaining > 0) {
    return paid !== null && Number.isFinite(paid) && paid > 0 ? "Partial" : "Unpaid";
  }
  if (row?.salePaymentType === "credit") return "Paid";
  if (paid !== null && Number.isFinite(paid)) {
    if (total > 0 && paid <= 0) return "Unpaid";
    if (total > 0 && paid < total) return "Partial";
  }
  return "Paid";
}
