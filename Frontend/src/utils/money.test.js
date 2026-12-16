import assert from "node:assert/strict";
import test from "node:test";
import { centsToNumber, formatMoney, formatQuantity, sumCents, toCents } from "./money.js";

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

test("toCents parses amounts without float drift", () => {
  assert.equal(toCents("0.10"), 10);
  assert.equal(toCents("19.99"), 1999);
  assert.equal(toCents(0.1), 10);
  assert.equal(toCents(0), 0);
  assert.equal(toCents("2500"), 250000);
});

test("toCents rejects malformed, negative, and sub-cent input", () => {
  assert.equal(toCents(""), null);
  assert.equal(toCents(null), null);
  assert.equal(toCents("abc"), null);
  assert.equal(toCents("1.005"), null);
  assert.equal(toCents(1.005), null);
  assert.equal(toCents("-5"), null);
  assert.equal(toCents(Infinity), null);
});

test("sumCents adds a basket exactly and converts back for display", () => {
  const basket = [toCents("0.10"), toCents("0.20")];
  assert.equal(sumCents(basket), 30);
  assert.equal(centsToNumber(sumCents(basket)), 0.3);
  assert.equal(sumCents([toCents("19.99"), toCents("0.01")]), 2000);
});
