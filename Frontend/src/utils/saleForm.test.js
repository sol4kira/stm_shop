import test from "node:test";
import assert from "node:assert/strict";
import {
  formatRemainingStock,
  isCreditBlockedByDebt,
  isSaleLineValid,
  remainingStockMilli,
  saleExceedsStock,
  saleLineCents,
  salePayloadItems,
  saleTotalCents,
} from "./saleForm.js";

test("sale lines require a valid unit quantity above zero and a valid price", () => {
  assert.equal(isSaleLineValid({ quantity: "2", salePrice: "10" }, "ctn"), true);
  assert.equal(isSaleLineValid({ quantity: "1.5", salePrice: "10" }, "ctn"), false);
  assert.equal(isSaleLineValid({ quantity: "1.250", salePrice: "10.01" }, "mt"), true);
  assert.equal(isSaleLineValid({ quantity: "0", salePrice: "10" }, "mt"), false);
  assert.equal(isSaleLineValid({ quantity: "1", salePrice: "bad" }, "pec"), false);
});

test("sale lines round each unit-aware line half up to cents", () => {
  assert.equal(saleLineCents({ quantity: "1.5", salePrice: "10.01" }, "mt"), 1502);
  assert.equal(saleLineCents({ quantity: "3", salePrice: "10.10" }, "ctn"), 3030);
  assert.equal(saleLineCents({ quantity: "1.5", salePrice: "10" }, "ctn"), 0);
});

test("sale total sums unit-aware lines", () => {
  const items = [
    { productId: 1, quantity: "2", salePrice: "10.10" },
    { productId: 2, quantity: "1.5", salePrice: "10.01" },
  ];
  const unitFor = (productId) => (productId === 1 ? "ctn" : "mt");
  assert.equal(saleTotalCents(items, unitFor), 2020 + 1502);
});

test("stock check compares quantities in the product's unit", () => {
  assert.equal(
    saleExceedsStock({ quantity: "5.251" }, { productQuantity: "5.250" }, "mt"),
    true
  );
  assert.equal(
    saleExceedsStock({ quantity: "5.250" }, { productQuantity: "5.250" }, "mt"),
    false
  );
  assert.equal(saleExceedsStock({ quantity: "11" }, { productQuantity: "10.000" }, "pec"), true);
  assert.equal(saleExceedsStock({ quantity: "1.5" }, { productQuantity: "10" }, "pec"), false);
  assert.equal(saleExceedsStock({ quantity: "2" }, null, "ctn"), false);
});

test("sale payload converts meter quantities to decimals", () => {
  const items = [
    { productId: 1, quantity: "1.250", salePrice: "10" },
    { productId: 2, quantity: "3", salePrice: "4" },
  ];
  const unitFor = (productId) => (productId === 1 ? "mt" : "pec");
  assert.deepEqual(salePayloadItems(items, unitFor), [
    { productId: 1, quantity: 1.25, salePrice: "10" },
    { productId: 2, quantity: 3, salePrice: "4" },
  ]);
});

test("remainingStockMilli leaves stock after the entered quantity and clamps at zero", () => {
  assert.equal(remainingStockMilli(10, "3", "pec"), 7000);
  assert.equal(remainingStockMilli("10", "10", "pec"), 0);
  assert.equal(remainingStockMilli(10, "11", "pec"), 0);
  assert.equal(remainingStockMilli("22.000", "1", "ctn"), 21000);
  assert.equal(remainingStockMilli("6.000", "1", "pec"), 5000);
  assert.equal(remainingStockMilli("2.500", "1.25", "mt"), 1250);
  assert.equal(remainingStockMilli(10, "", "pec"), null);
  assert.equal(remainingStockMilli(10, "0", "pec"), null);
  assert.equal(remainingStockMilli(10, "-1", "pec"), null);
  assert.equal(remainingStockMilli(10, "1.5", "pec"), null);
  assert.equal(remainingStockMilli(10, "abc", "pec"), null);
  assert.equal(remainingStockMilli(null, "1", "pec"), null);
});

test("formatRemainingStock renders stock left with the unit abbreviation", () => {
  assert.equal(formatRemainingStock(10, "3", "pec"), "7 pcs");
  assert.equal(formatRemainingStock(10, "10", "pec"), "0 pcs");
  assert.equal(formatRemainingStock(10, "11", "pec"), "0 pcs");
  assert.equal(formatRemainingStock("22.000", "1", "ctn"), "21 ctn");
  assert.equal(formatRemainingStock("2.5", "1.25", "mt"), "1.25 mt");
  assert.equal(formatRemainingStock(10, "", "pec"), "—");
  assert.equal(formatRemainingStock(10, "0", "pec"), "—");
});

test("isCreditBlockedByDebt blocks only unpaid credit above the limit", () => {
  assert.equal(
    isCreditBlockedByDebt({ outstandingDebt: 60000, maxCustomerDebt: 50000, creditCents: 100 }),
    true
  );
  assert.equal(
    isCreditBlockedByDebt({ outstandingDebt: 50000, maxCustomerDebt: 50000, creditCents: 100 }),
    false
  );
  assert.equal(
    isCreditBlockedByDebt({ outstandingDebt: 60000, maxCustomerDebt: 50000, creditCents: 0 }),
    false
  );
  assert.equal(
    isCreditBlockedByDebt({ outstandingDebt: 0, maxCustomerDebt: 50000, creditCents: 500 }),
    false
  );
});
