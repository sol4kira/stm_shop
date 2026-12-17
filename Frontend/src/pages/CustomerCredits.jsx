import CreditLedger from "../components/CreditLedger";

const config = {
  title: "Customer credits",
  creditEndpoint: "/api/sale-credit",
  partyEndpoint: "/api/customer",
  partyIdKey: "customerId",
  partyNameKey: "customerName",
  creditIdKey: "saleCreditId",
  creditAmountKey: "saleCreditAmount",
  originalKey: "saleCreditOriginalAmount",
  paidKey: "saleCreditPaidAmount",
  dueDateKey: "saleCreditDueDate",
  recordIdKey: "saleId",
  paymentIdKey: "saleCreditPaymentId",
  paymentAmountKey: "saleCreditPaymentAmount",
  paymentField: "saleCreditPaymentAmount",
  requestPrefix: "sale-pay",
  partyColumnLabel: "Customer name",
  recordColumnLabel: "Sale ID",
  searchLabel: "Search customer credits",
  sortLabel: "Sort customer credits",
  unknownPartyLabel: "Unknown customer",
  emptyMessage: "No customer credits found.",
  initialMessage: "Click Refresh to load customer credits.",
  loadErrorMessage: "Failed to load customer credits",
  paymentsUrl: (creditId) => `/api/sale-credit/${creditId}/payments`,
  paymentUrl: (creditId) => `/api/sale-credit/${creditId}/payment`,
};

function CustomerCredit() {
  return <CreditLedger config={config} />;
}

export default CustomerCredit;
