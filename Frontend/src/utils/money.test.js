import assert from "node:assert/strict";
import test from "node:test";
import { formatMoney, formatQuantity } from "./money.js";

test("formatMoney renders grouped thousands with two decimals and the ETB unit", () => {
  assert.equal(formatMoney(1234.5), "1,234.50 ETB");
  assert.equal(formatMoney(0), "0.00 ETB");
});

test("formatMoney distinguishes 'unknown' from zero", () => {
  assert.equal(formatMoney(null), "—");
  assert.equal(formatMoney(undefined), "—");
  assert.equal(formatMoney(""), "—");
  assert.equal(formatMoney("not-a-number"), "—");
});

test("formatMoney accepts numeric strings from the API", () => {
  assert.equal(formatMoney("2500"), "2,500.00 ETB");
});

test("formatQuantity groups whole quantities and hides unknowns", () => {
  assert.equal(formatQuantity(1200), "1,200");
  assert.equal(formatQuantity(0), "0");
  assert.equal(formatQuantity(undefined), "—");
});
