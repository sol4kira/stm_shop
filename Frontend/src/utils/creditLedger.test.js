import assert from "node:assert/strict";
import test from "node:test";
import {
  collectPaymentDates,
  formatPaymentDates,
  readCreditAmounts,
  sortCreditRows,
} from "./creditLedger.js";

test("readCreditAmounts derives initial and paid from remaining when fields are missing", () => {
  const config = {
    creditAmountKey: "saleCreditAmount",
    originalKey: "saleCreditOriginalAmount",
    paidKey: "saleCreditPaidAmount",
  };
  assert.deepEqual(readCreditAmounts(config, { saleCreditAmount: 40 }), {
    initialAmount: 40,
    paid: 0,
    remaining: 40,
  });
});

test("readCreditAmounts uses stored original and paid amounts", () => {
  const config = {
    creditAmountKey: "purchaseCreditAmount",
    originalKey: "purchaseCreditOriginalAmount",
    paidKey: "purchaseCreditPaidAmount",
  };
  assert.deepEqual(
    readCreditAmounts(config, {
      purchaseCreditAmount: "20.5",
      purchaseCreditOriginalAmount: 100,
      purchaseCreditPaidAmount: "79.5",
    }),
    { initialAmount: 100, paid: 79.5, remaining: 20.5 }
  );
});

test("readCreditAmounts falls back to initial minus remaining when paid is missing", () => {
  const config = {
    creditAmountKey: "purchaseCreditAmount",
    originalKey: "purchaseCreditOriginalAmount",
    paidKey: "purchaseCreditPaidAmount",
  };
  assert.deepEqual(
    readCreditAmounts(config, {
      purchaseCreditAmount: 30,
      purchaseCreditOriginalAmount: 100,
      purchaseCreditPaidAmount: null,
    }),
    { initialAmount: 100, paid: 70, remaining: 30 }
  );
});

test("collectPaymentDates merges direct and credit payment dates without duplicates", () => {
  const detail = {
    payment: [
      { salePaymentDate: "2026-07-09" },
      { salePaymentDate: "2026-07-09" },
      { salePaymentDate: null },
    ],
    creditPayments: [
      { paymentDate: "2026-07-09" },
      { paymentDate: "2026-07-12" },
    ],
  };
  assert.deepEqual(collectPaymentDates(detail, "salePaymentDate"), [
    "2026-07-09",
    "2026-07-12",
  ]);
  assert.deepEqual(collectPaymentDates(null, "salePaymentDate"), []);
});

test("formatPaymentDates renders DD/MM/YYYY dates and a dash when none exist", () => {
  assert.equal(
    formatPaymentDates(["2026-07-06", "2026-07-06", "2026-07-09", ""]),
    "06/07/2026, 09/07/2026"
  );
  assert.equal(formatPaymentDates([]), "—");
  assert.equal(formatPaymentDates(null), "—");
});

test("sortCreditRows sorts newest payment first, unpaid rows next by record, and by name", () => {
  const rows = [
    { partyName: "Zed", paymentDate: "", recordId: 4 },
    { partyName: "Bob", paymentDate: "2026-06-01", recordId: 1 },
    { partyName: "Amy", paymentDate: "", recordId: 7 },
    { partyName: "Cara", paymentDate: "2026-07-01", recordId: 2 },
    { partyName: "Dan", paymentDate: "2026-07-01", recordId: 3 },
  ];

  assert.deepEqual(
    sortCreditRows(rows, "date").map((row) => row.recordId),
    [3, 2, 1, 7, 4]
  );
  assert.deepEqual(
    sortCreditRows(rows, "name").map((row) => row.partyName),
    ["Amy", "Bob", "Cara", "Dan", "Zed"]
  );
});
