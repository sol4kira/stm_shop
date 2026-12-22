import CreditLedger from "../components/CreditLedger";

const config = {
  title: "Supplier credits",
  creditEndpoint: "/api/purchase-credit",
  partyEndpoint: "/api/supplier",
  partyIdKey: "supplierId",
  partyNameKey: "supplierName",
  partyTinKey: "supplierTin",
  partyCompanyKey: "supplierCompany",
  creditIdKey: "purchaseCreditId",
  creditAmountKey: "purchaseCreditAmount",
  originalKey: "purchaseCreditOriginalAmount",
  paidKey: "purchaseCreditPaidAmount",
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
  detail: {
    url: (recordId) => `/api/purchase/${recordId}`,
    rootKey: "purchase",
    dateKey: "purchaseDate",
    timeKey: "purchaseTime",
    totalKey: "purchaseTotalAmount",
    paymentTypeKey: "purchasePaymentType",
    paymentDateKey: "purchasePaymentDate",
    itemPriceKey: "purchasePrice",
    recordLabel: "Purchase",
    partyLabel: "Supplier name",
    dateLabel: "Purchase date",
    totalLabel: "Purchase total",
    timeLabel: "Purchase time",
  },
};

function SupplierCredit() {
  return <CreditLedger config={config} />;
}

export default SupplierCredit;
