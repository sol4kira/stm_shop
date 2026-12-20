import test from "node:test";
import assert from "node:assert/strict";
import {
  isSaleLineValid,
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
