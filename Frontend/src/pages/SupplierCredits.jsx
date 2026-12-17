import CreditLedger from "../components/CreditLedger";

const config = {
  title: "Supplier credits",
  creditEndpoint: "/api/purchase-credit",
  partyEndpoint: "/api/supplier",
  partyIdKey: "supplierId",
  partyNameKey: "supplierName",
  creditIdKey: "purchaseCreditId",
  creditAmountKey: "purchaseCreditAmount",
  originalKey: "purchaseCreditOriginalAmount",
  paidKey: "purchaseCreditPaidAmount",
  dueDateKey: "purchaseCreditDueDate",
  recordIdKey: "purchaseId",
  paymentIdKey: "purchaseCreditPaymentId",
  paymentAmountKey: "purchaseCreditPaymentAmount",
  paymentField: "purchaseCreditPaymentAmount",
  requestPrefix: "purchase-pay",
  partyColumnLabel: "Supplier name",
  recordColumnLabel: "Purchase ID",
  searchLabel: "Search supplier credits",
  sortLabel: "Sort supplier credits",
  unknownPartyLabel: "Unknown supplier",
  emptyMessage: "No supplier credits found.",
  initialMessage: "Click Refresh to load supplier credits.",
  loadErrorMessage: "Failed to load supplier credits",
  paymentsUrl: (creditId) => `/api/purchase-credit/${creditId}/payments`,
  paymentUrl: (creditId) => `/api/purchase-credit/${creditId}/payment`,
};

function SupplierCredit() {
  return <CreditLedger config={config} />;
}

export default SupplierCredit;
